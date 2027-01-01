-- Company-wide financial totals for active representatives.
-- Returns only two aggregate amounts; it does not expose other stores' invoice/payment rows.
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

  return query
  select
    coalesce(sum(r.outstanding), 0)::numeric,
    coalesce(sum(r.overdue_amount), 0)::numeric
  from public.invoice_financial_report r;
end;
$function$;

revoke all on function public.get_representative_company_financial_totals() from public;
revoke all on function public.get_representative_company_financial_totals() from anon;
grant execute on function public.get_representative_company_financial_totals() to authenticated;
