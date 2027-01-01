-- Admin-only monthly financial report with immutable completed-month snapshots.
create table if not exists public.monthly_reports (
  month_start date primary key,
  sales_total numeric(16,2) not null default 0,
  collections_total numeric(16,2) not null default 0,
  outstanding_balance numeric(16,2) not null default 0,
  overdue_balance numeric(16,2) not null default 0,
  is_finalized boolean not null default false,
  calculated_at timestamptz not null default now(),
  constraint monthly_reports_month_start_first_day check (extract(day from month_start) = 1)
);

alter table public.monthly_reports enable row level security;
drop policy if exists monthly_reports_admin_read on public.monthly_reports;
create policy monthly_reports_admin_read on public.monthly_reports
  for select to authenticated using ((select private.is_admin()));

revoke all on public.monthly_reports from anon, authenticated;
grant select on public.monthly_reports to authenticated;

create or replace function public.refresh_monthly_reports()
returns setof public.monthly_reports
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_current_month date := date_trunc('month', now() at time zone 'Africa/Lagos')::date;
  v_month date;
  v_next_month date;
  v_month_end date;
  v_finalized boolean;
begin
  if not private.is_admin() then
    raise exception 'Administrator access is required to view Monthly Report';
  end if;

  for v_month in
    select generate_series(date '2026-12-01', v_current_month, interval '1 month')::date
  loop
    v_next_month := (v_month + interval '1 month')::date;
    v_month_end := v_next_month - 1;
    v_finalized := v_month < v_current_month;

    insert into public.monthly_reports (
      month_start, sales_total, collections_total,
      outstanding_balance, overdue_balance, is_finalized, calculated_at
    )
    with invoice_balances as (
      select
        si.id,
        si.achievement,
        si.due_date,
        coalesce(si.supplied_date, si.report_period, (si.created_at at time zone 'Africa/Lagos')::date) as effective_date,
        coalesce(sum(c.amount) filter (where c.payment_date <= v_month_end), 0) as paid_by_month_end
      from public.sales_invoices si
      left join public.collections c on c.invoice_id = si.id
      group by si.id
    )
    select
      v_month,
      coalesce((
        select sum(si.achievement)
        from public.sales_invoices si
        where coalesce(si.is_opening_balance, false) = false
          and si.supplied_date >= v_month
          and si.supplied_date < v_next_month
      ), 0),
      coalesce((
        select sum(c.amount)
        from public.collections c
        where c.payment_date >= v_month
          and c.payment_date < v_next_month
      ), 0),
      coalesce((
        select sum(greatest(ib.achievement - ib.paid_by_month_end, 0))
        from invoice_balances ib
        where ib.effective_date <= v_month_end
      ), 0),
      coalesce((
        select sum(greatest(ib.achievement - ib.paid_by_month_end, 0))
        from invoice_balances ib
        where ib.effective_date <= v_month_end
          and ib.due_date is not null
          and ib.due_date <= v_month_end
      ), 0),
      v_finalized,
      now()
    on conflict (month_start) do update
      set sales_total = excluded.sales_total,
          collections_total = excluded.collections_total,
          outstanding_balance = excluded.outstanding_balance,
          overdue_balance = excluded.overdue_balance,
          calculated_at = now()
      where public.monthly_reports.is_finalized = false;
  end loop;

  return query
    select *
    from public.monthly_reports
    order by month_start desc;
end;
$$;

revoke all on function public.refresh_monthly_reports() from public, anon;
grant execute on function public.refresh_monthly_reports() to authenticated;
