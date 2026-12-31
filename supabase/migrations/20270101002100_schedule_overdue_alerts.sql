create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.queue_daily_overdue_payment_alerts()
returns integer language plpgsql security definer set search_path=public as $$
declare v_invoice record; v_recipient record; v_count integer:=0; v_today date:=(now() at time zone 'Africa/Lagos')::date; v_balance numeric; v_event_key text;
begin
  for v_invoice in
    select i.id,i.store_id,i.invoice_number,i.due_date,s.store_name
    from public.sales_invoices i join public.stores s on s.id=i.store_id
    where s.active=true and i.due_date is not null and i.due_date<v_today
  loop
    select coalesce((select i2.achievement from public.sales_invoices i2 where i2.id=v_invoice.id),0)
      - coalesce((select sum(c.amount) from public.collections c where c.invoice_id=v_invoice.id),0)
    into v_balance;
    if coalesce(v_balance,0)<=0 then continue; end if;
    for v_recipient in
      select p.id from public.profiles p where p.active=true and
        (p.role='admin' or exists(select 1 from public.store_assignments sa where sa.store_id=v_invoice.store_id and sa.representative_id=p.id and sa.active=true))
    loop
      v_event_key:='overdue:'||v_invoice.id::text||':'||v_today::text||':'||v_recipient.id::text;
      insert into public.notification_events(event_key,event_type,recipient_user_id,title,body,payload)
      values(v_event_key,'overdue_payment',v_recipient.id,'Overdue store payment',
        v_invoice.store_name || case when v_invoice.invoice_number is not null then ' (invoice '||v_invoice.invoice_number||')' else '' end ||
        ' has an overdue balance of ₦'||to_char(v_balance,'FM999,999,999,990.00')||'. Due date: '||v_invoice.due_date::text||'.',
        jsonb_build_object('invoice_id',v_invoice.id,'store_id',v_invoice.store_id,'balance',v_balance,'due_date',v_invoice.due_date))
      on conflict(event_key) do nothing;
      if found then v_count:=v_count+1; end if;
    end loop;
  end loop;
  return v_count;
end; $$;

select cron.unschedule(jobid) from cron.job where jobname='zane-daily-overdue-payment-alerts';
select cron.schedule('zane-daily-overdue-payment-alerts','0 7 * * *',
  $$select public.queue_daily_overdue_payment_alerts();$$);
