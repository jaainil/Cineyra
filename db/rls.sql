-- Row-Level Security policies for the Cineyra runtime role.
--
-- Apply this file AFTER db/migrations/0010_runtime_role.sql and AFTER wrapping
-- authenticated queries with the per-request app.user_id setting:
--
--   select set_config('app.user_id', $1, true);
--   select set_config('app.admin', $2, true); -- optional admin moderation
--
-- The HTTP driver opens one transaction per query, so the setting must be sent
-- in the same transaction as the statement (for example via
-- sql.transaction([sql`select set_config('app.user_id', ${userId}, true)`, query])).
-- Background jobs and migrations should connect as the owner (or set
-- app.role = 'service' via a dedicated login role) and are intentionally not
-- granted a blanket bypass here.
--
-- Visibility functions run as the owner (security definer) with an empty
-- search_path so RLS on the tables they inspect cannot recurse or hide rows.

create or replace function public.current_app_user()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(current_setting('app.user_id', true), '')::uuid;
$$;

create or replace function public.is_app_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('app.admin', true), '') = 'true';
$$;

create or replace function public.can_view_community_profile(subject uuid, viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select subject is not null and (
    subject is not distinct from viewer
    or (
      coalesce((select profile_visibility from public.user_settings where user_id = subject), 'public') = 'public'
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = subject and b.blocked_id = viewer)
           or (b.blocker_id = viewer and b.blocked_id = subject)
      )
    )
  );
$$;

create or replace function public.can_view_community_review(author uuid, viewer uuid, review_status text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select review_status = 'published' and public.can_view_community_profile(author, viewer);
$$;

grant execute on function public.current_app_user() to cineyra_app;
grant execute on function public.is_app_admin() to cineyra_app;
grant execute on function public.can_view_community_profile(uuid, uuid) to cineyra_app;
grant execute on function public.can_view_community_review(uuid, uuid, text) to cineyra_app;

-- Profiles: public visibility follows settings/blocks; only the owner writes.
alter table public.profiles enable row level security;
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles
  for select using (
    public.is_app_admin()
    or public.can_view_community_profile(id, public.current_app_user())
  );
drop policy if exists profiles_owner_write on public.profiles;
create policy profiles_owner_write on public.profiles
  for all using (id = public.current_app_user())
  with check (id = public.current_app_user());

-- Entries: owner has full access. Public readable only where the profile is
-- visible (aggregates and favorites shown on the profile).
alter table public.entries enable row level security;
drop policy if exists entries_read on public.entries;
create policy entries_read on public.entries
  for select using (
    user_id = public.current_app_user()
    or public.can_view_community_profile(user_id, public.current_app_user())
  );
drop policy if exists entries_owner on public.entries;
create policy entries_owner on public.entries
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());

alter table public.reviews enable row level security;
drop policy if exists reviews_read on public.reviews;
create policy reviews_read on public.reviews
  for select using (
    user_id = public.current_app_user()
    or public.is_app_admin()
    or public.can_view_community_review(user_id, public.current_app_user(), status)
  );
drop policy if exists reviews_owner on public.reviews;
create policy reviews_owner on public.reviews
  for all using (user_id = public.current_app_user() or public.is_app_admin())
  with check (user_id = public.current_app_user() or public.is_app_admin());

alter table public.tv_episodes_watched enable row level security;
drop policy if exists episodes_read on public.tv_episodes_watched;
create policy episodes_read on public.tv_episodes_watched
  for select using (
    user_id = public.current_app_user()
    or (
      public.can_view_community_profile(user_id, public.current_app_user())
      and coalesce((select show_watch_time from public.user_settings where user_id = tv_episodes_watched.user_id), true)
    )
  );
drop policy if exists episodes_owner on public.tv_episodes_watched;
create policy episodes_owner on public.tv_episodes_watched
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());

alter table public.review_likes enable row level security;
drop policy if exists review_likes_read on public.review_likes;
create policy review_likes_read on public.review_likes
  for select using (
    user_id = public.current_app_user()
    or exists (
      select 1 from public.reviews r
      where r.id = review_likes.review_id
        and public.can_view_community_review(r.user_id, public.current_app_user(), r.status)
    )
  );
drop policy if exists review_likes_owner on public.review_likes;
create policy review_likes_owner on public.review_likes
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());

alter table public.user_preferences enable row level security;
drop policy if exists preferences_read on public.user_preferences;
create policy preferences_read on public.user_preferences
  for select using (public.can_view_community_profile(user_id, public.current_app_user()));
drop policy if exists preferences_owner on public.user_preferences;
create policy preferences_owner on public.user_preferences
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());

alter table public.user_events enable row level security;
drop policy if exists events_owner on public.user_events;
create policy events_owner on public.user_events
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());

alter table public.review_tags enable row level security;
drop policy if exists review_tags_read on public.review_tags;
create policy review_tags_read on public.review_tags
  for select using (
    user_id = public.current_app_user()
    or exists (
      select 1 from public.reviews r
      where r.id = review_tags.review_id
        and (
          r.user_id = public.current_app_user()
          or (review_tags.status = 'accepted'
            and public.can_view_community_review(r.user_id, public.current_app_user(), r.status))
        )
    )
  );
drop policy if exists review_tags_insert on public.review_tags;
create policy review_tags_insert on public.review_tags
  for insert with check (
    exists (
      select 1 from public.reviews r
      where r.id = review_tags.review_id and r.user_id = public.current_app_user()
    )
  );
drop policy if exists review_tags_update on public.review_tags;
create policy review_tags_update on public.review_tags
  for update using (
    user_id = public.current_app_user()
    or exists (
      select 1 from public.reviews r
      where r.id = review_tags.review_id and r.user_id = public.current_app_user()
    )
  ) with check (
    user_id = public.current_app_user()
    or exists (
      select 1 from public.reviews r
      where r.id = review_tags.review_id and r.user_id = public.current_app_user()
    )
  );
drop policy if exists review_tags_delete on public.review_tags;
create policy review_tags_delete on public.review_tags
  for delete using (
    user_id = public.current_app_user()
    or exists (
      select 1 from public.reviews r
      where r.id = review_tags.review_id and r.user_id = public.current_app_user()
    )
  );

alter table public.notifications enable row level security;
drop policy if exists notifications_owner on public.notifications;
create policy notifications_owner on public.notifications
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());

alter table public.blocks enable row level security;
drop policy if exists blocks_read on public.blocks;
create policy blocks_read on public.blocks
  for select using (
    blocker_id = public.current_app_user() or blocked_id = public.current_app_user()
  );
drop policy if exists blocks_owner on public.blocks;
create policy blocks_owner on public.blocks
  for all using (blocker_id = public.current_app_user())
  with check (blocker_id = public.current_app_user());

alter table public.reports enable row level security;
drop policy if exists reports_read on public.reports;
create policy reports_read on public.reports
  for select using (reporter_id = public.current_app_user() or public.is_app_admin());
drop policy if exists reports_insert on public.reports;
create policy reports_insert on public.reports
  for insert with check (reporter_id = public.current_app_user());
drop policy if exists reports_admin_update on public.reports;
create policy reports_admin_update on public.reports
  for update using (reporter_id = public.current_app_user() or public.is_app_admin())
  with check (reporter_id = public.current_app_user() or public.is_app_admin());

alter table public.user_settings enable row level security;
drop policy if exists settings_read on public.user_settings;
create policy settings_read on public.user_settings
  for select using (public.can_view_community_profile(user_id, public.current_app_user()));
drop policy if exists settings_owner on public.user_settings;
create policy settings_owner on public.user_settings
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());

alter table public.review_moderation_actions enable row level security;
drop policy if exists moderation_actions_read on public.review_moderation_actions;
create policy moderation_actions_read on public.review_moderation_actions
  for select using (public.is_app_admin());
drop policy if exists moderation_actions_admin on public.review_moderation_actions;
create policy moderation_actions_admin on public.review_moderation_actions
  for all using (public.is_app_admin())
  with check (public.is_app_admin());

alter table public.recommendation_feedback enable row level security;
drop policy if exists recommendation_feedback_owner on public.recommendation_feedback;
create policy recommendation_feedback_owner on public.recommendation_feedback
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());

alter table public.recommendation_impressions enable row level security;
drop policy if exists recommendation_impressions_owner on public.recommendation_impressions;
create policy recommendation_impressions_owner on public.recommendation_impressions
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());

alter table public.ai_usage enable row level security;
drop policy if exists ai_usage_owner on public.ai_usage;
create policy ai_usage_owner on public.ai_usage
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());

alter table public.release_reminders enable row level security;
drop policy if exists release_reminders_owner on public.release_reminders;
create policy release_reminders_owner on public.release_reminders
  for all using (user_id = public.current_app_user())
  with check (user_id = public.current_app_user());
