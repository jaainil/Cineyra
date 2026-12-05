-- Cineyra application schema (public data lives alongside Managed Better Auth).
-- Neon Auth owns the neon_auth schema; everything here references it read-only.
-- Fresh installs: run this file, then `npm run migrate` for incremental changes.

create table if not exists public.profiles (
  id uuid primary key references neon_auth."user"(id) on delete cascade,
  username text not null unique,
  display_name text not null,
  bio text,
  avatar_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.entries (
  id bigserial primary key,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  movie_id integer not null,
  media_type text not null default 'movie',
  title text not null,
  poster_path text,
  release_date text,
  status text not null default 'watchlist' check (status in ('watchlist', 'watched')),
  rating integer check (rating between 1 and 10),
  favorite boolean not null default false,
  watched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, movie_id, media_type)
);

create index if not exists entries_user_updated_idx
  on public.entries (user_id, updated_at desc);

create table if not exists public.reviews (
  id bigserial primary key,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  movie_id integer not null,
  media_type text not null default 'movie',
  title text not null,
  poster_path text,
  release_date text,
  rating integer not null check (rating between 1 and 10),
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, movie_id, media_type)
);

create index if not exists reviews_movie_idx on public.reviews (movie_id, created_at desc);
alter table public.reviews add column if not exists genre_ratings jsonb not null default '{}'::jsonb;
alter table public.reviews add column if not exists vibes text[] not null default '{}';

create table if not exists public.tv_episodes_watched (
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  show_id integer not null,
  season integer not null check (season >= 0),
  episode integer not null check (episode > 0),
  watched_at timestamptz not null default now(),
  primary key (user_id, show_id, season, episode)
);

alter table public.entries add column if not exists ticket jsonb;
alter table public.entries add column if not exists runtime_minutes integer;
create index if not exists reviews_feed_idx on public.reviews (created_at desc);

create table if not exists public.review_likes (
  review_id bigint not null references public.reviews(id) on delete cascade,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (review_id, user_id)
);

alter table public.tv_episodes_watched add column if not exists runtime_minutes integer;

create table if not exists public.user_preferences (
  user_id uuid primary key references neon_auth."user"(id) on delete cascade,
  industries text[] not null default '{}',
  languages text[] not null default '{}',
  genres jsonb not null default '[]'::jsonb,
  directors jsonb not null default '[]'::jsonb,
  country text not null default 'IN',
  onboarding_completed boolean not null default false,
  personalization_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Personalisation event stream (starter films).
create table if not exists public.user_events (
  id bigserial primary key,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  movie_id integer,
  event_type text not null,
  surface text,
  value double precision,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists user_events_user_created_idx
  on public.user_events (user_id, created_at desc);
create index if not exists user_events_type_created_idx
  on public.user_events (event_type, created_at desc);

-- Profiles are created lazily by the API (`ensureProfile`) using the Neon Auth
-- user row. We cannot attach a trigger to neon_auth."user" with the database
-- owner role (TRIGGER is not granted on the managed auth schema).
--
-- Backfill every user that existed before the app schema was created.
insert into public.profiles (id, username, display_name)
select
  u.id,
  lower(regexp_replace(split_part(coalesce(nullif(u.name, ''), split_part(u.email, '@', 1)), ' ', 1), '[^a-zA-Z0-9]', '', 'g'))
    || substr(replace(u.id::text, '-', ''), 1, 4),
  coalesce(nullif(u.name, ''), split_part(u.email, '@', 1))
from neon_auth."user" u
on conflict (id) do nothing;

-- Review verdicts (Bakwaas / Time Pass / Go For It / Perfection).
alter table public.reviews add column if not exists verdict text;

-- People tagged in a review. Tagged users get the title added to their watched
-- library and a notification inviting them to share their own take.
create table if not exists public.review_tags (
  review_id bigint not null references public.reviews(id) on delete cascade,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (review_id, user_id)
);

create index if not exists review_tags_user_idx
  on public.review_tags (user_id, created_at desc);

create table if not exists public.notifications (
  id bigserial primary key,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  actor_id uuid references neon_auth."user"(id) on delete cascade,
  type text not null,
  review_id bigint references public.reviews(id) on delete cascade,
  movie_id integer,
  title text,
  body text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx
  on public.notifications (user_id, created_at desc);

alter table public.reviews drop constraint if exists reviews_verdict_check;
alter table public.reviews add constraint reviews_verdict_check
  check (verdict is null or verdict in ('bakwaas', 'time_pass', 'go_for_it', 'perfection'));

alter table public.notifications add column if not exists media_type text not null default 'movie';
