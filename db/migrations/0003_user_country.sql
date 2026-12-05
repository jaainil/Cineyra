-- Country chosen in onboarding; drives streaming availability and release regions.
alter table public.user_preferences
  add column if not exists country text not null default 'IN';

alter table public.user_preferences
  drop constraint if exists user_preferences_country_check;

alter table public.user_preferences
  add constraint user_preferences_country_check check (country ~ '^[A-Z]{2}$');
