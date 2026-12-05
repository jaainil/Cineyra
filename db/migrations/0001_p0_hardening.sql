-- Cineyra P0 hardening: moderation, consent, quotas, settings and indexes.
-- Run with `npm run migrate`. This migration is recorded in schema_migrations.

-- ---------------------------------------------------------------------------
-- Review moderation state
-- ---------------------------------------------------------------------------
alter table public.reviews
  add column if not exists status text not null default 'published';
alter table public.reviews alter column status set default 'published';
alter table public.reviews drop constraint if exists reviews_status_check;
alter table public.reviews add constraint reviews_status_check
  check (status in ('published', 'hidden', 'removed'));

alter table public.reviews
  add column if not exists report_count integer not null default 0;
alter table public.reviews add column if not exists moderated_at timestamptz;
alter table public.reviews
  add column if not exists moderated_by uuid references neon_auth."user"(id) on delete set null;

-- ---------------------------------------------------------------------------
-- Media type integrity
-- ---------------------------------------------------------------------------
alter table public.entries drop constraint if exists entries_media_type_check;
alter table public.entries add constraint entries_media_type_check
  check (media_type in ('movie', 'tv'));

alter table public.reviews drop constraint if exists reviews_media_type_check;
alter table public.reviews add constraint reviews_media_type_check
  check (media_type in ('movie', 'tv'));

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------
create table if not exists public.reports (
  id bigserial primary key,
  reporter_id uuid not null references neon_auth."user"(id) on delete cascade,
  review_id bigint references public.reviews(id) on delete cascade,
  target_user_id uuid references neon_auth."user"(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 500),
  details text check (details is null or char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  check (review_id is not null or target_user_id is not null)
);

create unique index if not exists reports_reporter_review_idx
  on public.reports (reporter_id, review_id) where review_id is not null;
create index if not exists reports_review_idx
  on public.reports (review_id, created_at desc);
create index if not exists reports_target_idx
  on public.reports (target_user_id, created_at desc);
create index if not exists reports_status_idx
  on public.reports (status, created_at desc);

-- ---------------------------------------------------------------------------
-- Blocks
-- ---------------------------------------------------------------------------
create table if not exists public.blocks (
  blocker_id uuid not null references neon_auth."user"(id) on delete cascade,
  blocked_id uuid not null references neon_auth."user"(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index if not exists blocks_blocked_idx on public.blocks (blocked_id);

-- ---------------------------------------------------------------------------
-- Tag consent
-- ---------------------------------------------------------------------------
alter table public.review_tags
  add column if not exists status text not null default 'pending';
alter table public.review_tags drop constraint if exists review_tags_status_check;
alter table public.review_tags add constraint review_tags_status_check
  check (status in ('pending', 'accepted', 'declined'));

-- Tags created before consent existed were already applied to libraries.
update public.review_tags set status = 'accepted' where status = 'pending';

-- Actionable tag notifications are deduplicated by the writer, not the DB.

-- ---------------------------------------------------------------------------
-- User privacy and notification settings
-- ---------------------------------------------------------------------------
create table if not exists public.user_settings (
  user_id uuid primary key references neon_auth."user"(id) on delete cascade,
  profile_visibility text not null default 'public'
    check (profile_visibility in ('public', 'private')),
  allow_tagging boolean not null default true,
  show_watch_time boolean not null default true,
  email_notifications boolean not null default true,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- AI usage ledger and fixed-window rate limits
-- ---------------------------------------------------------------------------
create table if not exists public.ai_usage (
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  day date not null default current_date,
  route text not null,
  count integer not null default 0,
  primary key (user_id, day, route)
);

create table if not exists public.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (bucket, window_start)
);

create index if not exists rate_limits_window_idx
  on public.rate_limits (window_start);

-- ---------------------------------------------------------------------------
-- Account deletion audit (no FK: the auth user is removed)
-- ---------------------------------------------------------------------------
create table if not exists public.account_deletions (
  user_id uuid primary key,
  deleted_at timestamptz not null default now(),
  auth_deleted boolean not null default false
);

-- ---------------------------------------------------------------------------
-- Hot-path indexes
-- ---------------------------------------------------------------------------
create index if not exists reviews_title_feed_idx
  on public.reviews (movie_id, media_type, created_at desc)
  where status = 'published';

create index if not exists entries_title_stats_idx
  on public.entries (movie_id, media_type)
  where rating is not null;

create index if not exists reviews_author_idx
  on public.reviews (user_id, created_at desc);

create index if not exists profiles_username_lower_idx
  on public.profiles (lower(username));

create index if not exists profiles_display_name_lower_idx
  on public.profiles (lower(display_name));

create extension if not exists pg_trgm;

create index if not exists profiles_username_trgm_idx
  on public.profiles using gin (lower(username) gin_trgm_ops);

create index if not exists profiles_display_name_trgm_idx
  on public.profiles using gin (lower(display_name) gin_trgm_ops);
