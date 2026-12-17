-- Track reminder delivery on the reminder row itself so clearing the inbox
-- does not resend it and a new release date (next episode/season) notifies
-- again. Apply before deploying the reminder server/script changes.

alter table public.release_reminders
  add column if not exists notified_release_date date,
  add column if not exists notified_lead_days integer;

-- Existing reminders that already produced a notification must not fire again
-- when this ships.
update public.release_reminders r
set notified_release_date = r.release_date,
    notified_lead_days = r.lead_days
where exists (
  select 1 from public.notifications n
  where n.user_id = r.user_id
    and n.type = 'release_reminder'
    and n.movie_id = r.movie_id
    and n.media_type = r.media_type
);

-- Delivery is now claimed atomically by updating the reminder row, so the
-- one-notification-per-title index would block future episode/season alerts.
drop index if exists public.notifications_release_reminder_unique_idx;
