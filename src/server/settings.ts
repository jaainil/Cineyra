import { getSql } from '@/server/db';

export type UserSettings = {
  profileVisibility: 'public' | 'private';
  allowTagging: boolean;
  showWatchTime: boolean;
  emailNotifications: boolean;
};

const DEFAULTS: UserSettings = {
  profileVisibility: 'public',
  allowTagging: true,
  showWatchTime: true,
  emailNotifications: true,
};

function mapSettings(row: Record<string, any> | undefined): UserSettings {
  if (!row) return DEFAULTS;
  return {
    profileVisibility: row.profile_visibility === 'private' ? 'private' : 'public',
    allowTagging: row.allow_tagging !== false,
    showWatchTime: row.show_watch_time !== false,
    emailNotifications: row.email_notifications !== false,
  };
}

export async function getSettings(userId: string): Promise<UserSettings> {
  const sql = getSql();
  const rows = await sql`
    select profile_visibility, allow_tagging, show_watch_time, email_notifications
    from public.user_settings where user_id = ${userId}::uuid limit 1
  `;
  return mapSettings(rows[0] as Record<string, any> | undefined);
}

export async function saveSettings(
  userId: string,
  input: Partial<UserSettings>
): Promise<UserSettings> {
  const current = await getSettings(userId);
  const next: UserSettings = {
    profileVisibility:
      input.profileVisibility === 'public' || input.profileVisibility === 'private'
        ? input.profileVisibility
        : current.profileVisibility,
    allowTagging: typeof input.allowTagging === 'boolean' ? input.allowTagging : current.allowTagging,
    showWatchTime:
      typeof input.showWatchTime === 'boolean' ? input.showWatchTime : current.showWatchTime,
    emailNotifications:
      typeof input.emailNotifications === 'boolean'
        ? input.emailNotifications
        : current.emailNotifications,
  };

  const sql = getSql();
  const rows = await sql`
    insert into public.user_settings (
      user_id, profile_visibility, allow_tagging, show_watch_time, email_notifications, updated_at
    )
    values (
      ${userId}::uuid, ${next.profileVisibility}, ${next.allowTagging},
      ${next.showWatchTime}, ${next.emailNotifications}, now()
    )
    on conflict (user_id) do update set
      profile_visibility = excluded.profile_visibility,
      allow_tagging = excluded.allow_tagging,
      show_watch_time = excluded.show_watch_time,
      email_notifications = excluded.email_notifications,
      updated_at = now()
    returning profile_visibility, allow_tagging, show_watch_time, email_notifications
  `;
  return mapSettings(rows[0] as Record<string, any> | undefined);
}

export async function isProfilePublic(userId: string) {
  const settings = await getSettings(userId);
  return settings.profileVisibility === 'public';
}
