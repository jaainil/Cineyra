-- Shared visibility rules for community reads and writes.
create function public.can_view_community_profile(subject uuid, viewer uuid)
returns boolean language sql stable as $$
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

create function public.can_view_community_review(author uuid, viewer uuid, review_status text)
returns boolean language sql stable as $$
  select review_status = 'published' and public.can_view_community_profile(author, viewer);
$$;

create table public.review_moderation_actions (
  id bigint generated always as identity primary key,
  review_id bigint references public.reviews(id) on delete set null,
  report_id bigint references public.reports(id) on delete set null,
  moderator_id uuid references neon_auth."user"(id) on delete set null,
  action text not null check (action in ('auto_hide', 'hide', 'remove', 'dismiss')),
  created_at timestamptz not null default now()
);

-- Repair counters left behind by the old multi-request report write.
update public.reviews r
set report_count = (
  select count(*) from public.reports p where p.review_id = r.id
)
where r.report_count > 0 or exists (select 1 from public.reports p where p.review_id = r.id);

with hidden as (
  update public.reviews r
  set status = 'hidden', moderated_at = now()
  where r.status = 'published' and (
    select count(*) from public.reports p where p.review_id = r.id and p.status = 'open'
  ) >= 5
  returning id
)
insert into public.review_moderation_actions (review_id, action)
select id, 'auto_hide' from hidden;

-- Keep the whole-show decision separate from episode-derived watched status.
alter table public.entries add column tv_manually_watched boolean not null default false;

-- Older rows do not record intent. Preserve explicit ratings, reviews and
-- watched shows with no episodes; otherwise treat the episodes as the signal.
update public.entries e
set tv_manually_watched = true
where e.media_type = 'tv' and e.status = 'watched' and (
  e.rating is not null
  or exists (
    select 1 from public.reviews r
    where r.user_id = e.user_id and r.movie_id = e.movie_id and r.media_type = 'tv'
  )
  or not exists (
    select 1 from public.tv_episodes_watched t where t.user_id = e.user_id and t.show_id = e.movie_id
  )
);

-- Repair shows moved to watchlist before progress and manual status agreed.
update public.entries e
set status = 'watched', watched_at = coalesce(e.watched_at, (
  select min(t.watched_at) from public.tv_episodes_watched t
  where t.user_id = e.user_id and t.show_id = e.movie_id
))
where e.media_type = 'tv' and e.status = 'watchlist' and exists (
  select 1 from public.tv_episodes_watched t where t.user_id = e.user_id and t.show_id = e.movie_id
);
