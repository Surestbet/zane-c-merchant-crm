create or replace function public.queue_high_outstanding_alerts(p_store_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_store_name text; v_balance numeric; v_recipient record; v_event_key text;
begin
  select s.store_name into v_store_name from public.stores s where s.id=p_store_id and s.active=true;
  if v_store_name is null then return; end if;
  select
    coalesce((select sum(i.achievement) from public.sales_invoices i where i.store_id=p_store_id),0)
    - coalesce((select sum(c.amount) from public.collections c join public.sales_invoices i on i.id=c.invoice_id where i.store_id=p_store_id),0)
  into v_balance;
  if v_balance < 500000 then return; end if;
  v_event_key := 'high-outstanding:' || p_store_id::text || ':' || (now() at time zone 'Africa/Lagos')::date::text;
  for v_recipient in
    select p.id from public.profiles p where p.active=true and
      (p.role='admin' or exists(select 1 from public.store_assignments sa where sa.store_id=p_store_id and sa.representative_id=p.id and sa.active=true))
  loop
    insert into public.notification_events(event_key,event_type,recipient_user_id,title,body,payload)
    values(v_event_key || ':' || v_recipient.id::text,'high_outstanding',v_recipient.id,'High store outstanding',
      v_store_name || ' has an outstanding balance of ₦' || to_char(v_balance,'FM999,999,999,990.00') || '. The alert threshold is ₦500,000.',
      jsonb_build_object('store_id',p_store_id,'balance',v_balance))
    on conflict(event_key) do nothing;
  end loop;
end; $$;

create or replace function public.trigger_high_outstanding_from_invoice()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  perform public.queue_high_outstanding_alerts(new.store_id);
  if tg_op='UPDATE' and old.store_id is distinct from new.store_id then perform public.queue_high_outstanding_alerts(old.store_id); end if;
  return new;
end; $$;

create or replace function public.trigger_high_outstanding_from_collection()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_store_id uuid;
begin
  if tg_op='DELETE' then
    select i.store_id into v_store_id from public.sales_invoices i where i.id=old.invoice_id;
    if v_store_id is not null then perform public.queue_high_outstanding_alerts(v_store_id); end if;
    return old;
  end if;
  select i.store_id into v_store_id from public.sales_invoices i where i.id=new.invoice_id;
  if v_store_id is not null then perform public.queue_high_outstanding_alerts(v_store_id); end if;
  if tg_op='UPDATE' and old.invoice_id is distinct from new.invoice_id then
    select i.store_id into v_store_id from public.sales_invoices i where i.id=old.invoice_id;
    if v_store_id is not null then perform public.queue_high_outstanding_alerts(v_store_id); end if;
  end if;
  return new;
end; $$;

drop trigger if exists trg_high_outstanding_invoice on public.sales_invoices;
create trigger trg_high_outstanding_invoice after insert or update of achievement,store_id on public.sales_invoices
for each row execute function public.trigger_high_outstanding_from_invoice();
drop trigger if exists trg_high_outstanding_collection on public.collections;
create trigger trg_high_outstanding_collection after insert or update or delete on public.collections
for each row execute function public.trigger_high_outstanding_from_collection();

create or replace function public.queue_monthly_target_milestones()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_month date; v_target numeric; v_sales numeric; v_percent integer; v_recipient record; v_event_key text;
begin
  if new.supplied_date is null or coalesce(new.is_opening_balance,false) then return new; end if;
  v_month := date_trunc('month',new.supplied_date)::date;
  select t.target_amount into v_target from public.monthly_sales_targets t where t.month_start=v_month;
  if v_target is null or v_target<=0 then return new; end if;
  select coalesce(sum(i.achievement),0) into v_sales from public.sales_invoices i
  where i.supplied_date>=v_month and i.supplied_date<(v_month+interval '1 month')::date and coalesce(i.is_opening_balance,false)=false;
  for v_percent in select milestone from (values(50),(75),(100)) as milestones(milestone) where v_sales>=v_target*milestone/100.0
  loop
    v_event_key := 'monthly-target:' || v_month::text || ':' || v_percent::text;
    for v_recipient in select p.id from public.profiles p where p.active=true
    loop
      insert into public.notification_events(event_key,event_type,recipient_user_id,title,body,payload)
      values(v_event_key || ':' || v_recipient.id::text,'monthly_target_milestone',v_recipient.id,'Monthly sales target progress',
        'The business has reached ' || v_percent::text || '% of its monthly sales target for ' || to_char(v_month,'FMMonth YYYY') ||
        '. Current sales: ₦' || to_char(v_sales,'FM999,999,999,990.00') || ' of ₦' || to_char(v_target,'FM999,999,999,990.00') || '.',
        jsonb_build_object('month_start',v_month,'milestone_percent',v_percent,'sales',v_sales,'target',v_target))
      on conflict(event_key) do nothing;
    end loop;
  end loop;
  return new;
end; $$;

drop trigger if exists trg_monthly_target_milestones on public.sales_invoices;
create trigger trg_monthly_target_milestones after insert or update of achievement,supplied_date,is_opening_balance on public.sales_invoices
for each row execute function public.queue_monthly_target_milestones();
