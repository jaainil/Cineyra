import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { api } from '@/lib/api';
import type { MediaKind } from '@/types/movie';

export const REMINDER_OPTIONS = [
  { days: 0, label: 'On release day' },
  { days: 1, label: '1 day before' },
  { days: 3, label: '3 days before' },
  { days: 7, label: '1 week before' },
  { days: 14, label: '2 weeks before' },
] as const;

/**
 * A reminder option is only useful when its lead time still lands in the
 * future. If a title is 8 days away, "2 weeks before" has already passed, so
 * hide it. Keep the currently selected lead visible so it can be removed.
 */
export function availableReminderOptions(daysUntilRelease: number, activeLeadDays?: number | null) {
  return REMINDER_OPTIONS.filter(
    (option) => option.days < daysUntilRelease || option.days === activeLeadDays
  );
}

export type Reminder = {
  movieId: number;
  mediaType: MediaKind;
  title: string;
  posterPath: string | null;
  releaseDate: string;
  leadDays: number;
  createdAt: string;
};

type LocalNotifications = typeof import('expo-notifications');

let notifications: Promise<LocalNotifications | null> | null = null;

/** Local device alerts mirror the in-app reminder on native builds. */
function localNotifications() {
  notifications ??= Platform.OS === 'web'
    ? Promise.resolve(null)
    : import('expo-notifications').then((module) => {
        module.setNotificationHandler({
          handleNotification: async () => ({
            shouldShowBanner: true,
            shouldShowList: true,
            shouldPlaySound: false,
            shouldSetBadge: false,
          }),
        });
        return module;
      }).catch(() => null);
  return notifications;
}

async function scheduleLocalReminder(reminder: Reminder) {
  const module = await localNotifications();
  if (!module) return;
  const permission = await module.getPermissionsAsync();
  if (!permission.granted) {
    const requested = await module.requestPermissionsAsync();
    if (!requested.granted) return;
  }
  if (Platform.OS === 'android') {
    await module.setNotificationChannelAsync('release-reminders', {
      name: 'Release reminders',
      importance: module.AndroidImportance.DEFAULT,
    });
  }
  // Honor the chosen lead time (previously always release day 09:00, while
  // the server-side in-app notification respected leadDays).
  const release = new Date(`${reminder.releaseDate}T09:00:00`);
  const triggerDate = new Date(release);
  triggerDate.setDate(triggerDate.getDate() - (reminder.leadDays || 0));
  const releaseLabel = new Date(`${reminder.releaseDate}T12:00:00`).toLocaleDateString();
  const body = reminder.leadDays > 0
    ? `Releases on ${releaseLabel} — ${reminder.leadDays} day${reminder.leadDays === 1 ? '' : 's'} to go.`
    : `Releases today, ${releaseLabel}.`;
  await module.scheduleNotificationAsync({
    identifier: `release-${reminder.mediaType}-${reminder.movieId}`,
    content: {
      title: reminder.title,
      body,
      data: {
        url: reminder.mediaType === 'tv' ? `/tv/${reminder.movieId}` : `/movie/${reminder.movieId}`,
      },
    },
    trigger: {
      type: module.SchedulableTriggerInputTypes.DATE,
      // A trigger in the past fires immediately on most platforms; clamp to
      // now so a same-day lead doesn't schedule a silently dropped alert.
      date: triggerDate.getTime() > Date.now() ? triggerDate : new Date(),
      channelId: 'release-reminders',
    },
  });
}

async function cancelLocalReminder(mediaType: MediaKind, movieId: number) {
  const module = await localNotifications();
  if (module) await module.cancelScheduledNotificationAsync(`release-${mediaType}-${movieId}`);
}

export function useReleaseReminder(mediaType: MediaKind, movieId: number, enabled: boolean) {
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      const result = await api<{ reminders: Reminder[] }>('/api/reminders');
      setReminder(result.reminders.find(
        (item) => item.movieId === movieId && item.mediaType === mediaType,
      ) ?? null);
    } catch {
      // The title page still works if reminder state cannot be loaded.
    }
  }, [enabled, mediaType, movieId]);

  useEffect(() => {
    // Loading is asynchronous, so state updates happen after the effect settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function setLeadDays(days: number) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (reminder && days === reminder.leadDays) {
        await api(`/api/reminders?movieId=${movieId}&mediaType=${mediaType}`, { method: 'DELETE' });
        await cancelLocalReminder(mediaType, movieId).catch(() => undefined);
        setReminder(null);
        return;
      }
      const result = await api<{ reminder: Reminder }>('/api/reminders', {
        method: 'POST',
        body: { movieId, mediaType, leadDays: days },
      });
      setReminder(result.reminder);
      await scheduleLocalReminder(result.reminder).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update this reminder.');
    } finally {
      setBusy(false);
    }
  }

  return { reminder, busy, error, setLeadDays };
}
