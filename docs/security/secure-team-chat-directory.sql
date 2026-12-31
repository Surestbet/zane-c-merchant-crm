-- ZANE C MERCHANT CRM: restrict the Team Chat directory to signed-in users.
-- Prepared from a read-only audit of the current Supabase project.
-- This is a GRANT-only change: it does not alter tables, rows, RLS policies,
-- authentication settings, or existing chat messages.
--
-- Review before running in the Supabase SQL Editor.

begin;

revoke select on table public.team_chat_members from anon, public;
grant select on table public.team_chat_members to authenticated, service_role;

commit;

-- Verification (run after applying):
select
  has_table_privilege('anon', 'public.team_chat_members', 'select') as anon_can_read,
  has_table_privilege('authenticated', 'public.team_chat_members', 'select') as authenticated_can_read,
  has_table_privilege('service_role', 'public.team_chat_members', 'select') as service_role_can_read;

-- Expected: false, true, true.
