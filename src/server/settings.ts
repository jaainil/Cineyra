import { getSql } from '@/server/db';
import { invalidateProfile } from '@/server/profile-cache';

export type UserSettings = {
  profileVisibility: 'public' | 'private';
  allowTagging: boolean;
  showWatchTime: boolean;
  emailNotifications: boolean;
  taggingNotifications: boolean;
  releaseReminders: boolean;
};

const DEFAULTS: UserSettings = {
  profileVisibility: 'public',
  allowTagging: true,
  showWatchTime: true,
  emailNotifications: true,
  taggingNotifications: true,
  releaseReminders: true,
};

function mapSettings(row: Record<string, any> | undefined): UserSettings {
  if (!row) return DEFAULTS;
  return {
    profileVisibility: row.profile_visibility === 'private' ? 'private' : 'public',
    allowTagging: row.allow_tagging !== false,
    showWatchTime: row.show_watch_time !== false,
    emailNotifications: row.email_notifications !== false,
    taggingNotifications: row.tagging_notifications !== false,
    releaseReminders: row.release_reminders !== false,
  };
}

export async function getSettings(userId: string): Promise<UserSettings> {
  const rows = await getSql()`
    select profile_visibility, allow_tagging, show_watch_time, email_notifications,
      tagging_notifications, release_reminders
    from public.user_settings where user_id = ${userId}::uuid limit 1
  `;
  return mapSettings(rows[0] as Record<string, any> | undefined);
}

export async function saveSettings(
  userId: string,
  input: Partial<UserSettings>
): Promise<UserSettings> {
  const rows = await getSql()`
    insert into public.user_settings (
      user_id, profile_visibility, allow_tagging, show_watch_time, email_notifications,
      tagging_notifications, release_reminders, updated_at
    )
    values (
      ${userId}::uuid, coalesce(${input.profileVisibility ?? null}::text, ${DEFAULTS.profileVisibility}),
      coalesce(${input.allowTagging ?? null}::boolean, ${DEFAULTS.allowTagging}),
      coalesce(${input.showWatchTime ?? null}::boolean, ${DEFAULTS.showWatchTime}),
      coalesce(${input.emailNotifications ?? null}::boolean, ${DEFAULTS.emailNotifications}),
      coalesce(${input.taggingNotifications ?? null}::boolean, ${DEFAULTS.taggingNotifications}),
      coalesce(${input.releaseReminders ?? null}::boolean, ${DEFAULTS.releaseReminders}), now()
    )
    on conflict (user_id) do update set
      profile_visibility = coalesce(${input.profileVisibility ?? null}::text, user_settings.profile_visibility),
      allow_tagging = coalesce(${input.allowTagging ?? null}::boolean, user_settings.allow_tagging),
      show_watch_time = coalesce(${input.showWatchTime ?? null}::boolean, user_settings.show_watch_time),
      email_notifications = coalesce(${input.emailNotifications ?? null}::boolean, user_settings.email_notifications),
      tagging_notifications = coalesce(${input.taggingNotifications ?? null}::boolean, user_settings.tagging_notifications),
      release_reminders = coalesce(${input.releaseReminders ?? null}::boolean, user_settings.release_reminders),
      updated_at = now()
    returning profile_visibility, allow_tagging, show_watch_time, email_notifications,
      tagging_notifications, release_reminders
  `;
  await invalidateProfile(userId);
  return mapSettings(rows[0] as Record<string, any> | undefined);
}

export async function isProfilePublic(userId: string) {
  const settings = await getSettings(userId);
  return settings.profileVisibility === 'public';
}
