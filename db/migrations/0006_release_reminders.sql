-- Release reminders and per-channel in-app notification controls.
create table public.release_reminders (
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  movie_id integer not null,
  media_type text not null check (media_type in ('movie', 'tv')),
  title text not null,
  poster_path text,
  release_date date not null,
  lead_days integer not null check (lead_days between 0 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, movie_id, media_type)
);

create index release_reminders_due_idx
  on public.release_reminders (release_date, lead_days);

drop trigger if exists release_reminders_set_updated_at on public.release_reminders;
create trigger release_reminders_set_updated_at
  before update on public.release_reminders
  for each row execute function public.set_updated_at();

alter table public.user_settings
  add column if not exists tagging_notifications boolean not null default true,
  add column if not exists release_reminders boolean not null default true;

-- The tag in-app notification is separate from the social consent toggle.
update public.user_settings set tagging_notifications = false where not allow_tagging;
