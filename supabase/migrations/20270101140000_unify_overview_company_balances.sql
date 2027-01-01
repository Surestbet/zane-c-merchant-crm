-- Use one secure, authoritative company-wide balance calculation for both admins and representatives.
create or replace function public.get_company_financial_totals()
returns table(outstanding_total numeric, overdue_total numeric)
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
      and p.role in ('admin', 'representative')
      and p.active = true
  ) then
    raise exception 'Active CRM user access required' using errcode = '42501';
  end if;

  select mr.outstanding_balance into v_opening_outstanding
  from public.monthly_reports mr
  where mr.is_finalized = true and mr.month_start < v_month_start
  order by mr.month_start desc
  limit 1;

  if v_opening_outstanding is null then
    select coalesce(sum(r.outstanding), 0)
    into v_opening_outstanding
    from public.invoice_financial_report r;
  end if;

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

  select coalesce(sum(r.overdue_amount), 0)
  into v_overdue
  from public.invoice_financial_report r;

  return query
  select greatest(coalesce(v_opening_outstanding, 0) + v_month_sales - v_month_collections, 0), coalesce(v_overdue, 0);
end;
$function$;

revoke all on function public.get_company_financial_totals() from public, anon;
grant execute on function public.get_company_financial_totals() to authenticated;
