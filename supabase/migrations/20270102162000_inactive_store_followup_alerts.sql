create schema if not exists private;

create or replace function private.queue_daily_inactive_store_alerts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_store record;
  v_recipient record;
  v_reference_date date;
  v_inactive_days integer;
  v_event_key text;
  v_body text;
  v_count integer := 0;
begin
  for v_store in
    select
      s.id,
      s.store_name,
      s.created_at::date as registration_date,
      max(i.supplied_date) filter (where coalesce(i.is_opening_balance, false) = false) as last_purchase_date
    from public.stores s
    left join public.sales_invoices i on i.store_id = s.id
    where s.active = true
    group by s.id, s.store_name, s.created_at
    having coalesce(
      max(i.supplied_date) filter (where coalesce(i.is_opening_balance, false) = false),
      s.created_at::date
    ) <= v_today - 30
  loop
    v_reference_date := coalesce(v_store.last_purchase_date, v_store.registration_date);
    v_inactive_days := v_today - v_reference_date;

    if v_store.last_purchase_date is null then
      v_body := v_store.store_name || ' has no recorded purchase since registration on ' ||
        v_reference_date::text || ' (' || v_inactive_days::text ||
        ' days). Please contact the store and follow up on a new order.';
    else
      v_body := v_store.store_name || ' has not recorded a purchase since ' ||
        v_reference_date::text || ' (' || v_inactive_days::text ||
        ' days). Please contact the store and follow up on a new order.';
    end if;

    for v_recipient in
      select p.id
      from public.profiles p
      where p.active = true
        and p.deleted_at is null
        and (
          p.role = 'admin'
          or exists (
            select 1
            from public.store_assignments sa
            where sa.store_id = v_store.id
              and sa.representative_id = p.id
              and sa.active = true
          )
        )
    loop
      v_event_key := 'inactive-store:' || v_store.id::text || ':' ||
        v_reference_date::text || ':' || v_recipient.id::text;

      insert into public.notification_events (
        event_key, event_type, recipient_user_id, title, body, payload
      )
      values (
        v_event_key,
        'inactive_store_followup',
        v_recipient.id,
        'Inactive store — follow-up required',
        v_body,
        jsonb_build_object(
          'store_id', v_store.id,
          'last_purchase_date', v_store.last_purchase_date,
          'reference_date', v_reference_date,
          'inactive_days', v_inactive_days,
          'page', 'Inactive Stores'
        )
      )
      on conflict (event_key) do nothing;

      if found then
        v_count := v_count + 1;
      end if;
    end loop;
  end loop;

  return v_count;
end;
$$;

revoke all on function private.queue_daily_inactive_store_alerts() from public, anon, authenticated;
grant execute on function private.queue_daily_inactive_store_alerts() to postgres, service_role;

do $$
declare
  existing_job_id bigint;
begin
  select jobid into existing_job_id
  from cron.job
  where jobname = 'zane-daily-inactive-store-followups';

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;
end;
$$;

select cron.schedule(
  'zane-daily-inactive-store-followups',
  '0 7 * * *',
  $$select private.queue_daily_inactive_store_alerts();$$
);
