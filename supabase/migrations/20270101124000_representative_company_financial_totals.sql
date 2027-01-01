-- Company-wide carried-forward financial totals for active representatives.
-- Returns only aggregate amounts; it does not expose other stores' invoice/payment rows.
create or replace function public.get_representative_company_financial_totals()
returns table (
  outstanding_total numeric,
  overdue_total numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_month_start date := date_trunc('month', now() at time zone 'Africa/Lagos')::date;
  v_opening_outstanding numeric := 0;
  v_month_sales numeric := 0;
  v_month_collections numeric := 0;
  v_overdue numeric := 0;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'representative'
      and p.active = true
  ) then
    raise exception 'Active representative access required' using errcode = '42501';
  end if;

  -- Carry forward the last finalized month-end balance, including any
  -- approved company-level reconciliation already recorded in Monthly Report.
  select mr.outstanding_balance
    into v_opening_outstanding
  from public.monthly_reports mr
  where mr.is_finalized = true
    and mr.month_start < v_month_start
  order by mr.month_start desc
  limit 1;

  -- If there is no finalized prior month, fall back to the invoice ledger.
  if v_opening_outstanding is null then
    select coalesce(sum(r.outstanding), 0)
      into v_opening_outstanding
    from public.invoice_financial_report r;
  end if;

  -- Add this month's new supplies and subtract this month's recorded receipts.
  select coalesce(sum(i.achievement), 0)
    into v_month_sales
  from public.sales_invoices i
  where coalesce(i.is_opening_balance, false) = false
    and i.supplied_date >= v_month_start
    and i.supplied_date <= v_today;

  select coalesce(sum(c.amount), 0)
    into v_month_collections
  from public.collections c
  where c.payment_date >= v_month_start
    and c.payment_date <= v_today;

  -- Overdue remains based on each invoice's unpaid amount and original due date,
  -- so the age continues across month boundaries as payments are applied.
  select coalesce(sum(r.overdue_amount), 0)
    into v_overdue
  from public.invoice_financial_report r;

  return query
  select greatest(v_opening_outstanding + v_month_sales - v_month_collections, 0),
         v_overdue;
end;
$function$;

revoke all on function public.get_representative_company_financial_totals() from public;
revoke all on function public.get_representative_company_financial_totals() from anon;
grant execute on function public.get_representative_company_financial_totals() to authenticated;
