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
  const sql = getSql();
  const rows = await sql`
    insert into public.user_settings (
      user_id, profile_visibility, allow_tagging, show_watch_time, email_notifications, updated_at
    )
    values (
      ${userId}::uuid, coalesce(${input.profileVisibility ?? null}::text, ${DEFAULTS.profileVisibility}),
      coalesce(${input.allowTagging ?? null}::boolean, ${DEFAULTS.allowTagging}),
      coalesce(${input.showWatchTime ?? null}::boolean, ${DEFAULTS.showWatchTime}),
      coalesce(${input.emailNotifications ?? null}::boolean, ${DEFAULTS.emailNotifications}), now()
    )
    on conflict (user_id) do update set
      profile_visibility = coalesce(${input.profileVisibility ?? null}::text, user_settings.profile_visibility),
      allow_tagging = coalesce(${input.allowTagging ?? null}::boolean, user_settings.allow_tagging),
      show_watch_time = coalesce(${input.showWatchTime ?? null}::boolean, user_settings.show_watch_time),
      email_notifications = coalesce(${input.emailNotifications ?? null}::boolean, user_settings.email_notifications),
      updated_at = now()
    returning profile_visibility, allow_tagging, show_watch_time, email_notifications
  `;
  return mapSettings(rows[0] as Record<string, any> | undefined);
}

export async function isProfilePublic(userId: string) {
  const settings = await getSettings(userId);
  return settings.profileVisibility === 'public';
}
