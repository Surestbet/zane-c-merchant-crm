create extension if not exists pg_net with schema extensions;

create or replace function public.is_valid_business_alert_cron_secret(candidate_secret text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    (select decrypted_secret = candidate_secret
     from vault.decrypted_secrets
     where name = 'BUSINESS_ALERT_CRON_SECRET'
     limit 1),
    false
  );
$$;
revoke all on function public.is_valid_business_alert_cron_secret(text) from public, anon, authenticated;
grant execute on function public.is_valid_business_alert_cron_secret(text) to service_role;

do $$
declare existing_job_id bigint;
begin
  select jobid into existing_job_id from cron.job where jobname = 'zane-business-alert-delivery';
  if existing_job_id is not null then perform cron.unschedule(existing_job_id); end if;
end;
$$;

select cron.schedule(
  'zane-business-alert-delivery',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://pkgxchjqghscdybpjycb.supabase.co/functions/v1/deliver-business-alerts',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-business-alert-cron-secret',
        (select decrypted_secret from vault.decrypted_secrets
         where name = 'BUSINESS_ALERT_CRON_SECRET' limit 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    ) as request_id;
  $job$
);
