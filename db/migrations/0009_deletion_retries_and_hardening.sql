-- Account-deletion retries, idempotent reminders and hot-path indexes.

alter table public.account_deletions
  add column if not exists attempts integer not null default 0,
  add column if not exists last_attempt_at timestamptz,
  add column if not exists last_error text,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists auth_deleted_at timestamptz;

update public.account_deletions
set auth_deleted_at = coalesce(auth_deleted_at, deleted_at)
where auth_deleted;

create index if not exists account_deletions_pending_idx
  on public.account_deletions (next_attempt_at)
  where not auth_deleted;

-- Release reminders are one row per user and title; materialization can run
-- from both the app and the scheduler. Keep the oldest notification and
-- enforce uniqueness at the database boundary instead of relying on locks.
delete from public.notifications a
using public.notifications b
where a.type = 'release_reminder'
  and b.type = 'release_reminder'
  and a.id > b.id
  and a.user_id = b.user_id
  and a.movie_id = b.movie_id
  and a.media_type = b.media_type;

create unique index if not exists notifications_release_reminder_unique_idx
  on public.notifications (user_id, movie_id, media_type)
  where type = 'release_reminder';

-- Hot-path indexes found by the production-readiness audit.
create index if not exists entries_user_media_updated_idx
  on public.entries (user_id, media_type, updated_at desc, id desc);
create index if not exists review_likes_user_idx
  on public.review_likes (user_id, created_at desc);
create index if not exists reviews_user_status_idx
  on public.reviews (user_id, status, created_at desc);
create index if not exists tv_episodes_user_show_idx
  on public.tv_episodes_watched (user_id, show_id);
create index if not exists notifications_user_type_idx
  on public.notifications (user_id, type, created_at desc);
create index if not exists review_tags_review_status_idx
  on public.review_tags (review_id, status);

create or replace function public.cleanup_operational_data()
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from public.rate_limits where window_start < now() - interval '2 days';
  delete from public.ai_usage where day < current_date - interval '90 days';
  -- Keep pending identity removals until the auth cleanup job confirms them.
  delete from public.account_deletions
  where auth_deleted and deleted_at < now() - interval '1 year';
end;
$$;
