-- Recommendation intelligence: Taste DNA inputs, feedback and impression logging.

-- Explicit onboarding signals that were previously derived or missing.
alter table public.user_preferences
  add column if not exists moods text[] not null default '{}';

alter table public.user_preferences
  add column if not exists discovery_level integer not null default 25;

alter table public.user_preferences drop constraint if exists user_preferences_discovery_level_check;
alter table public.user_preferences
  add constraint user_preferences_discovery_level_check
  check (discovery_level between 0 and 100);

-- What we actually showed, so future learning can measure the ranker instead
-- of benefiting from selection bias.
create table if not exists public.recommendation_impressions (
  id bigserial primary key,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  request_id text not null,
  movie_id integer not null,
  rail_key text not null,
  position integer not null check (position >= 0),
  model_version text,
  shown_at timestamptz not null default now(),
  unique (user_id, request_id, rail_key, position)
);

create index if not exists recommendation_impressions_user_idx
  on public.recommendation_impressions (user_id, shown_at desc);
create index if not exists recommendation_impressions_movie_idx
  on public.recommendation_impressions (movie_id, shown_at desc);

-- Explicit controls on individual recommendations.
create table if not exists public.recommendation_feedback (
  id bigserial primary key,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  movie_id integer not null,
  action text not null
    check (action in ('more_like_this', 'less_like_this', 'already_watched', 'not_interested')),
  surface text,
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, movie_id, action)
);

create index if not exists recommendation_feedback_user_idx
  on public.recommendation_feedback (user_id, created_at desc);
