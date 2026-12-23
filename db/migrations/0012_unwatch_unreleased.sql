-- Titles could be marked watched before release. Move them back to the
-- watchlist so they do not flip to "watched" by themselves on release day, and
-- so profile counts match the app. The API now rejects these writes.
-- One day of slack covers viewers whose local date is ahead of UTC.

delete from public.tv_episodes_watched t
using public.entries e
where e.user_id = t.user_id
  and e.movie_id = t.show_id
  and e.media_type = 'tv'
  and e.release_date > to_char(now() + interval '1 day', 'YYYY-MM-DD');

update public.entries
set status = 'watchlist',
    watched_at = null,
    tv_manually_watched = false
where status = 'watched'
  and release_date > to_char(now() + interval '1 day', 'YYYY-MM-DD');
