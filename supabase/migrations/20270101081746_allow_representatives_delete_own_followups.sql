drop policy if exists "Representatives delete own followups" on public.store_followups;
create policy "Representatives delete own followups"
on public.store_followups
for delete
to authenticated
using (created_by = auth.uid() and private.can_access_store(store_id));
