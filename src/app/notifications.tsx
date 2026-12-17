import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { PressScale } from '@/components/ui/press-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, radius } from '@/constants/tokens';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { confirmAction } from '@/lib/confirm';
import { timeAgo } from '@/lib/format';
import { useLibrary } from '@/lib/library-context';
import type { AppNotification } from '@/types/movie';

function NotificationsSkeleton() {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.skeletonList}>
      {[0, 1, 2].map((index) => (
        <View key={index} style={styles.skeletonRow}>
          <Skeleton width={38} height={38} radius={19} />
          <View style={styles.skeletonText}>
            <Skeleton width="58%" height={12} />
            <Skeleton width="86%" height={10} />
            <Skeleton width="24%" height={9} />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const { user, isLoading: authLoading } = useAuth();
  const { refresh: refreshLibrary } = useLibrary();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState('');
  const [tagError, setTagError] = useState<{ id: number; message: string } | null>(null);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    if (!user) {
      setNotifications([]);
      setLoading(false);
      return;
    }
    try {
      const result = await api<{ notifications: AppNotification[] }>('/api/notifications');
      setNotifications(result.notifications);
      setLoadError('');
      setClearError('');
      // Mark everything read once the screen has been seen, and clear the
      // unread dots locally so the UI doesn't contradict the server.
      void api('/api/notifications', { method: 'POST' })
        .then(() => {
          setNotifications((previous) => previous.map((item) => ({ ...item, read: true })));
        })
        .catch(() => undefined);
    } catch (error) {
      // Keep any already-loaded list; only an empty, failed first load shows
      // the error state (previously masqueraded as "Nothing yet").
      setLoadError(error instanceof Error ? error.message : 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Unlike the tab screens, notifications has no useApi mount fetch: this
  // focus effect is its only initial load, so it must run on first focus too.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  async function onRefresh() {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }

  async function clearAll() {
    if (!notifications.length || clearing || busyId !== null) return;
    const confirmed = await confirmAction({
      title: 'Clear all notifications?',
      message: 'This removes every notification and dismisses pending tag requests.',
      confirmLabel: 'Clear all',
      destructive: true,
    });
    if (!confirmed) return;
    setClearing(true);
    setClearError('');
    setTagError(null);
    try {
      await api('/api/notifications', { method: 'DELETE' });
      setNotifications([]);
    } catch (error) {
      setClearError(error instanceof Error ? error.message : 'Could not clear notifications. Try again.');
    } finally {
      setClearing(false);
    }
  }

  function open(notification: AppNotification) {
    if (!notification.movieId) return;
    if (notification.mediaType === 'tv') router.push(`/tv/${notification.movieId}`);
    else router.push(`/movie/${notification.movieId}`);
  }

  async function respond(item: AppNotification, action: 'accept' | 'decline') {
    if (!item.reviewId || busyId !== null) return;
    setBusyId(item.id);
    setTagError(null);
    try {
      await api('/api/tags', {
        method: 'POST',
        body: { reviewId: item.reviewId, action },
      });
      setNotifications((previous) =>
        previous.map((entry) =>
          entry.id === item.id
            ? { ...entry, tagStatus: action === 'accept' ? 'accepted' : 'declined', read: true }
            : entry
        )
      );
      if (action === 'accept') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        void refreshLibrary();
      } else {
        void Haptics.selectionAsync();
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        setTagError({ id: item.id, message: 'This tag request is no longer available.' });
        await load();
      } else {
        setTagError({
          id: item.id,
          message: error instanceof Error ? error.message : 'Could not update this request. Try again.',
        });
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={notifications}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.gold}
            colors={[colors.gold]}
            progressBackgroundColor={colors.panel}
          />
        }
        ListHeaderComponent={
          <View>
            <View style={styles.header}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Go back"
                haptic="selection"
                hitSlop={4}
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
                style={styles.back}>
                <Ionicons name="arrow-back" size={18} color={colors.text} />
              </PressScale>
              <Text accessibilityRole="header" style={styles.title}>Notifications</Text>
            </View>
            {user && notifications.length > 0 ? (
              <View style={styles.clearRow}>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Clear all notifications"
                  accessibilityState={{ disabled: clearing, busy: clearing }}
                  haptic="selection"
                  hitSlop={4}
                  disabled={clearing}
                  onPress={() => void clearAll()}
                  style={[styles.clear, clearing && styles.disabled]}>
                  {clearing ? (
                    <ActivityIndicator size="small" color={colors.textSecondary} />
                  ) : (
                    <Ionicons name="trash-outline" size={14} color={colors.textSecondary} />
                  )}
                  <Text style={styles.clearText}>{clearing ? 'Clearing…' : 'Clear all'}</Text>
                </PressScale>
              </View>
            ) : null}
            {!!clearError && (
              <Text accessibilityLiveRegion="polite" style={styles.clearError}>{clearError}</Text>
            )}
          </View>
        }
        renderItem={({ item }) => {
          const actor = item.actor?.displayName ?? 'Someone';
          const release = item.type === 'release_reminder';
          const copy = release
            ? { title: item.title ?? 'Release reminder', body: item.body ?? '' }
            : { title: `${actor} tagged you in a review`, body: item.body ?? 'Share your take on it too.' };          return (
            <PressScale
              accessibilityRole={item.movieId ? 'button' : undefined}
              accessibilityLabel={copy.title}
              haptic={item.movieId ? 'selection' : 'none'}
              disabled={!item.movieId && item.type !== 'review_tag'}
              onPress={() => open(item)}
              style={styles.row}>
              {release ? (
                <View style={styles.releaseIcon}>
                  <Ionicons name="notifications" size={16} color={colors.ink} />
                </View>
              ) : (
                <Avatar
                  name={actor}
                  uri={item.actor?.avatarUrl ?? null}
                  seed={item.actor?.id ?? String(item.id)}
                  size={38}
                />
              )}
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>
                  {release ? (
                    <Text style={styles.strong}>{copy.title}</Text>
                  ) : (
                    <Text style={styles.strong}>{actor}</Text>
                  )}
                  {release ? '' : ' tagged you in a review'}
                </Text>
                {item.title && !release ? (
                  <Text style={styles.movie} numberOfLines={1}>
                    {item.title}
                  </Text>
                ) : null}
                <Text style={styles.meta} numberOfLines={2}>
                  {release && item.releaseDate
                    ? `${copy.body} Release date: ${new Date(`${item.releaseDate}T12:00:00`).toLocaleDateString()}.`
                    : copy.body}
                </Text>
                <Text style={styles.time}>{timeAgo(item.createdAt)}</Text>
                {tagError?.id === item.id ? (
                  <Text accessibilityLiveRegion="polite" style={styles.tagError}>{tagError.message}</Text>
                ) : null}
              </View>
              {!item.read ? <View style={styles.unread} /> : null}
              {item.type === 'review_tag' && item.tagStatus === 'pending' ? (
                <View style={styles.tagActions}>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel="Save to watchlist"
                    accessibilityState={{ busy: busyId === item.id, disabled: busyId === item.id }}
                    haptic="selection"
                    hitSlop={6}
                    disabled={busyId === item.id}
                    onPress={(event) => {
                      event.stopPropagation?.();
                      void respond(item, 'accept');
                    }}
                    style={styles.tagAccept}>
                    {busyId === item.id ? (
                      <ActivityIndicator size="small" color={colors.ink} />
                    ) : (
                      <Text style={styles.tagAcceptText}>Save</Text>
                    )}
                  </PressScale>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss request"
                    accessibilityState={{ disabled: busyId === item.id }}
                    haptic="selection"
                    hitSlop={6}
                    disabled={busyId === item.id}
                    onPress={(event) => {
                      event.stopPropagation?.();
                      void respond(item, 'decline');
                    }}
                    style={[styles.tagDecline, busyId === item.id && styles.disabled]}>
                    <Text style={styles.tagDeclineText}>Dismiss</Text>
                  </PressScale>
                </View>
              ) : item.movieId ? (
                <Ionicons name="chevron-forward" size={15} color={colors.textFaint} />
              ) : null}
            </PressScale>
          );
        }}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          loading || authLoading ? (
            <NotificationsSkeleton />
          ) : loadError && user ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="Couldn’t load notifications"
              body={loadError}
              actionLabel="Retry"
              onAction={() => void load()}
            />
          ) : (
            <EmptyState
              icon="notifications-outline"
              title={user ? 'Nothing yet' : 'Sign in to see notifications'}
              body={
                user
                  ? 'When someone tags you in a review, it will show up here.'
                  : 'Notifications are tied to your Cineyra profile.'
              }
              actionLabel={user ? undefined : 'Sign in'}
              onAction={user ? undefined : () => router.replace('/sign-in?mode=signin')}
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tagError: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 13,
  },
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingHorizontal: 20 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 12,
  },
  back: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  title: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 28,
  },
  clearRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingBottom: 4,
  },
  clear: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  clearText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  clearError: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 13,
    paddingBottom: 8,
  },
  disabled: { opacity: 0.5 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
  },
  releaseIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  rowText: { flex: 1, gap: 3 },
  rowTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  strong: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
  movie: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  meta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  time: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    marginTop: 2,
  },
  unread: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.gold,
  },
  tagActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tagAccept: {
    paddingHorizontal: 10,
    minHeight: 32,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  tagAcceptText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 10.5,
  },
  tagDecline: {
    paddingHorizontal: 9,
    minHeight: 32,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  tagDeclineText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10.5,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  loading: { paddingVertical: 60, alignItems: 'center' },
  skeletonList: { paddingVertical: 8 },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  skeletonText: { flex: 1, gap: 5 },
});
