-- P1 data integrity: updated_at triggers, dead-schema removal, retention helper.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

alter table public.profiles
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists entries_set_updated_at on public.entries;
create trigger entries_set_updated_at
  before update on public.entries
  for each row execute function public.set_updated_at();

drop trigger if exists reviews_set_updated_at on public.reviews;
create trigger reviews_set_updated_at
  before update on public.reviews
  for each row execute function public.set_updated_at();

drop trigger if exists user_preferences_set_updated_at on public.user_preferences;
create trigger user_preferences_set_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

drop trigger if exists user_settings_set_updated_at on public.user_settings;
create trigger user_settings_set_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

-- Legacy recommendation caches are no longer read or written.
drop table if exists public.movie_embeddings;
drop table if exists public.movie_embeddings_cloud;
drop table if exists public.recommendation_models;

alter table public.user_preferences drop column if exists ai_provider;
alter table public.user_preferences drop column if exists ai_model;

create index if not exists ai_usage_day_idx on public.ai_usage (day);

-- Operational retention. Called by `npm run cleanup` or a scheduled job.
create or replace function public.cleanup_operational_data()
returns void
language plpgsql
as $$
begin
  delete from public.rate_limits where window_start < now() - interval '2 days';
  delete from public.ai_usage where day < current_date - interval '90 days';
  delete from public.account_deletions where deleted_at < now() - interval '1 year';
end;
$$;
