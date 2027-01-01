alter table public.profiles
  add column if not exists deleted_at timestamptz;

create index if not exists profiles_not_deleted_idx
  on public.profiles (created_at desc)
  where deleted_at is null;
