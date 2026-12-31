-- Atomic, retry-safe Excel imports for ZANE C MERCHANT CRM.
-- Review and apply only after the matching frontend change has been tested.
-- One function call creates stores, invoices, collections, import batch and row audit
-- records in one PostgreSQL transaction. Any error rolls back the entire import.

create or replace function public.import_sales_workbook(
  p_batch_id uuid,
  p_file_name text,
  p_report_period date,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_user_id uuid := auth.uid();
  v_existing public.import_batches%rowtype;
  v_row jsonb;
  v_group record;
  v_store_id uuid;
  v_invoice_id uuid;
  v_row_count integer := 0;
  v_collection_count integer := 0;
  v_opening_count integer := 0;
  v_store_count integer := 0;
  v_row_number integer;
  v_store_name text;
  v_is_opening boolean;
  v_collection numeric;
  v_outstanding numeric;
  v_invoice_number text;
begin
  if v_user_id is null or not private.is_admin() then
    raise exception 'Only an active administrator can import a workbook.'
      using errcode = '42501';
  end if;

  if p_batch_id is null then
    raise exception 'An import reference is required.';
  end if;
  if nullif(btrim(p_file_name), '') is null then
    raise exception 'The workbook file name is required.';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'The workbook rows must be supplied as a JSON array.';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    raise exception 'The workbook contains no importable rows.';
  end if;
  if jsonb_array_length(p_rows) > 10000 then
    raise exception 'A single import cannot exceed 10,000 rows.';
  end if;

  -- The primary key on import_batches serializes concurrent retries using the
  -- same deterministic batch ID. A completed batch is returned, never reinserted.
  insert into public.import_batches
    (id, file_name, uploaded_by, status, total_rows, imported_rows)
  values
    (p_batch_id, p_file_name, v_user_id, 'processing',
     jsonb_array_length(p_rows), 0)
  on conflict (id) do nothing;

  select * into v_existing
  from public.import_batches
  where id = p_batch_id
  for update;

  if v_existing.uploaded_by is distinct from v_user_id then
    raise exception 'This import reference belongs to another user.'
      using errcode = '42501';
  end if;

  if v_existing.status = 'completed' then
    select count(*)::integer into v_collection_count
    from public.collections
    where reference = 'Excel import ' || p_batch_id::text;

    return jsonb_build_object(
      'success', true,
      'already_imported', true,
      'batch_id', p_batch_id,
      'imported_rows', v_existing.imported_rows,
      'total_rows', v_existing.total_rows,
      'collections', v_collection_count
    );
  end if;

  if v_existing.status <> 'processing' then
    raise exception 'This import reference is not available for processing.';
  end if;

  -- Validate the full payload before writing business records.
  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    v_row_number := coalesce(nullif(v_row->>'row_number','')::integer, 0);
    v_store_name := nullif(btrim(v_row->>'store_name'), '');
    v_is_opening := coalesce((v_row->>'is_opening_balance')::boolean, false);
    v_collection := coalesce(nullif(v_row->>'collection_amount','')::numeric, 0);
    v_outstanding := coalesce(nullif(v_row->>'outstanding','')::numeric, 0);

    if v_store_name is null then
      raise exception 'Row %: store name is missing.', v_row_number;
    end if;
    if coalesce((v_row->>'create_store')::boolean, false) = false
       and nullif(v_row->>'store_id','') is null then
      raise exception 'Row % (%): select an existing store or choose Add as a new store.',
        v_row_number, v_store_name;
    end if;
    if coalesce(nullif(v_row->>'achievement','')::numeric, 0) <= 0 then
      raise exception 'Row % (%): invoice amount must be greater than zero.',
        v_row_number, v_store_name;
    end if;
    if v_collection < 0 or v_outstanding < 0 then
      raise exception 'Row % (%): collection and outstanding amounts cannot be negative.',
        v_row_number, v_store_name;
    end if;
    if v_is_opening then
      if v_outstanding > 0 and v_collection <= 0
         and nullif(v_row->>'due_date','') is null then
        raise exception 'Row % (%): due date required for unpaid brought-forward balance.',
          v_row_number, v_store_name;
      end if;
    else
      if nullif(v_row->>'supplied_date','') is null then
        raise exception 'Row % (%): supply date is missing.',
          v_row_number, v_store_name;
      end if;
    end if;
  end loop;

  -- Create each store selected as new once, inside this same transaction.
  for v_group in
    select min(btrim(value->>'store_name')) as store_name
    from jsonb_array_elements(p_rows)
    where coalesce((value->>'create_store')::boolean, false)
    group by lower(btrim(value->>'store_name'))
  loop
    if not exists (
      select 1 from public.stores s
      where lower(btrim(s.store_name)) = lower(btrim(v_group.store_name))
    ) then
      insert into public.stores (store_name, state, active)
      values (v_group.store_name, 'Edo', true);
    end if;
  end loop;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    v_row_number := coalesce(nullif(v_row->>'row_number','')::integer, 0);
    v_store_name := btrim(v_row->>'store_name');

    if coalesce((v_row->>'create_store')::boolean, false) then
      select s.id into v_store_id
      from public.stores s
      where lower(btrim(s.store_name)) = lower(btrim(v_store_name))
      order by s.created_at asc
      limit 1;
    else
      v_store_id := (v_row->>'store_id')::uuid;
      if not exists (select 1 from public.stores s where s.id = v_store_id) then
        raise exception 'Row % (%): the selected store no longer exists.',
          v_row_number, v_store_name;
      end if;
    end if;

    v_is_opening := coalesce((v_row->>'is_opening_balance')::boolean, false);
    v_collection := coalesce(nullif(v_row->>'collection_amount','')::numeric, 0);
    v_invoice_number := nullif(btrim(v_row->>'invoice_number'), '');

    insert into public.sales_invoices (
      store_id, invoice_number, supplied_date, target, achievement,
      credit_days, due_date, is_opening_balance, report_period, notes, created_by
    ) values (
      v_store_id,
      coalesce(v_invoice_number,
        (case when v_is_opening then 'OPEN-' else 'IMP-' end)
        || upper(substr(replace(p_batch_id::text, '-', ''), 1, 8))
        || '-' || lpad(v_row_number::text, 4, '0')),
      nullif(v_row->>'supplied_date','')::date,
      coalesce(nullif(v_row->>'target','')::numeric, 0),
      (v_row->>'achievement')::numeric,
      coalesce(nullif(v_row->>'credit_days','')::integer, 21),
      nullif(v_row->>'due_date','')::date,
      v_is_opening,
      coalesce(nullif(v_row->>'report_period','')::date, p_report_period),
      nullif(v_row->>'notes',''),
      v_user_id
    ) returning id into v_invoice_id;

    if v_collection > 0 then
      insert into public.collections (
        invoice_id, amount, payment_date, method, reference, notes, created_by
      ) values (
        v_invoice_id,
        v_collection,
        nullif(v_row->>'payment_date','')::date,
        'Imported',
        'Excel import ' || p_batch_id::text,
        'Collection imported from ' || p_file_name || ' (row ' || v_row_number || ')',
        v_user_id
      );
      v_collection_count := v_collection_count + 1;
    end if;

    insert into public.import_rows (
      batch_id, original_data, matched_store_id, status,
      validation_errors, file_name
    ) values (
      p_batch_id,
      coalesce(v_row->'original_data', '{}'::jsonb),
      v_store_id,
      'imported',
      '[]'::jsonb,
      p_file_name
    );

    v_row_count := v_row_count + 1;
    if v_is_opening then
      v_opening_count := v_opening_count + 1;
    end if;
  end loop;

  select count(distinct matched_store_id)::integer into v_store_count
  from public.import_rows
  where batch_id = p_batch_id;

  update public.import_batches
  set status = 'completed',
      total_rows = v_row_count,
      imported_rows = v_row_count
  where id = p_batch_id;

  return jsonb_build_object(
    'success', true,
    'already_imported', false,
    'batch_id', p_batch_id,
    'imported_rows', v_row_count,
    'opening_balances', v_opening_count,
    'stores', v_store_count,
    'collections', v_collection_count
  );
end;
$function$;

-- Functions in public are executable by PUBLIC by default. Remove that default
-- and allow only authenticated callers; the function independently checks admin.
revoke all on function public.import_sales_workbook(uuid, text, date, jsonb)
  from public, anon;
grant execute on function public.import_sales_workbook(uuid, text, date, jsonb)
  to authenticated;
