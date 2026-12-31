create or replace function public.queue_quarterly_ranking_alert()
returns integer language plpgsql security definer set search_path=public as $$
declare
  v_today date:=(now() at time zone 'Africa/Lagos')::date;
  v_quarter integer:=extract(quarter from ((now() at time zone 'Africa/Lagos')::date-interval '1 day'))::integer;
  v_year integer:=extract(year from ((now() at time zone 'Africa/Lagos')::date-interval '1 day'))::integer;
  v_recipient record; v_count integer:=0; v_key text;
begin
  if extract(month from v_today) not in (1,4,7,10) or extract(day from v_today)<>1 then return 0; end if;
  v_key:='quarterly-ranking-ready:'||v_year::text||':Q'||v_quarter::text;
  for v_recipient in select p.id from public.profiles p where p.active=true
  loop
    insert into public.notification_events(event_key,event_type,recipient_user_id,title,body,payload)
    values(v_key||':'||v_recipient.id::text,'quarterly_ranking',v_recipient.id,'Quarterly store ranking updated',
      'The store ranking board for Q'||v_quarter::text||' '||v_year::text||' is ready. Open the CRM to review the latest store rankings.',
      jsonb_build_object('ranking_year',v_year,'ranking_quarter',v_quarter))
    on conflict(event_key) do nothing;
    if found then v_count:=v_count+1; end if;
  end loop;
  return v_count;
end; $$;

select cron.unschedule(jobid) from cron.job where jobname='zane-quarterly-ranking-alert';
select cron.schedule('zane-quarterly-ranking-alert','5 7 * * *',
  $$select public.queue_quarterly_ranking_alert();$$);
