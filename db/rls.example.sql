-- OPT-IN Row-Level Security draft. Do not run this against production yet.
--
-- The HTTP driver executes each query in its own implicit transaction, so
-- `set_config('app.user_id', ..., true)` must be wrapped around every
-- authenticated query. The app currently connects with the database owner,
-- which bypasses RLS. To enable this safely:
--   1. Create a login role `cineyra_app` with no BYPASSRLS and grant only DML.
--   2. Point DATABASE_URL at that role.
--   3. Add a `withUser(userId, queries)` helper that runs
--      `select set_config('app.user_id', $1, true)` and the query in one
--      `sql.transaction([...])` call.
--   4. Run this file, then run the full P0/P1 test suites.
--
-- Policies below are a starting point, not a drop-in production migration.

create role cineyra_app nologin;

grant usage on schema public to cineyra_app;
grant select, insert, update, delete on
  public.profiles,
  public.entries,
  public.reviews,
  public.review_likes,
  public.review_tags,
  public.notifications,
  public.user_preferences,
  public.user_settings,
  public.tv_episodes_watched,
  public.blocks,
  public.reports
to cineyra_app;

alter table public.entries enable row level security;
alter table public.reviews enable row level security;
alter table public.review_likes enable row level security;
alter table public.review_tags enable row level security;
alter table public.notifications enable row level security;
alter table public.user_preferences enable row level security;
alter table public.user_settings enable row level security;
alter table public.tv_episodes_watched enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.profiles enable row level security;

create policy profiles_read on public.profiles
  for select using (true);
create policy profiles_write on public.profiles
  for all using (id = current_setting('app.user_id', true)::uuid)
  with check (id = current_setting('app.user_id', true)::uuid);

create policy entries_owner on public.entries
  for all using (user_id = current_setting('app.user_id', true)::uuid)
  with check (user_id = current_setting('app.user_id', true)::uuid);

create policy reviews_read on public.reviews
  for select using (
    status = 'published'
    or user_id = current_setting('app.user_id', true)::uuid
  );
create policy reviews_write on public.reviews
  for all using (user_id = current_setting('app.user_id', true)::uuid)
  with check (user_id = current_setting('app.user_id', true)::uuid);

-- Like counts are public; only the owner can add or remove their own like.
create policy review_likes_read on public.review_likes
  for select using (true);
create policy review_likes_write on public.review_likes
  for all using (user_id = current_setting('app.user_id', true)::uuid)
  with check (user_id = current_setting('app.user_id', true)::uuid);

create policy notifications_owner on public.notifications
  for all using (user_id = current_setting('app.user_id', true)::uuid)
  with check (user_id = current_setting('app.user_id', true)::uuid);

create policy preferences_owner on public.user_preferences
  for all using (user_id = current_setting('app.user_id', true)::uuid)
  with check (user_id = current_setting('app.user_id', true)::uuid);

create policy settings_read on public.user_settings
  for select using (true);
create policy settings_write on public.user_settings
  for all using (user_id = current_setting('app.user_id', true)::uuid)
  with check (user_id = current_setting('app.user_id', true)::uuid);

create policy episodes_owner on public.tv_episodes_watched
  for all using (user_id = current_setting('app.user_id', true)::uuid)
  with check (user_id = current_setting('app.user_id', true)::uuid);

create policy blocks_owner on public.blocks
  for all using (
    blocker_id = current_setting('app.user_id', true)::uuid
    or blocked_id = current_setting('app.user_id', true)::uuid
  )
  with check (blocker_id = current_setting('app.user_id', true)::uuid);

create policy reports_owner on public.reports
  for all using (reporter_id = current_setting('app.user_id', true)::uuid)
  with check (reporter_id = current_setting('app.user_id', true)::uuid);

-- review_tags needs a write policy that lets a review author tag other users:
-- exists (
--   select 1 from public.reviews r
--   where r.id = review_id
--     and r.user_id = current_setting('app.user_id', true)::uuid
-- )
-- Reads should expose accepted tags publicly. Add both before enabling RLS.
