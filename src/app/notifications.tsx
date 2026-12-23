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

import { AuthFeedback } from '@/components/ui/auth-page';
import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { PressScale } from '@/components/ui/press-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { confirmAction } from '@/lib/confirm';
import { timeAgo } from '@/lib/format';
import { useLibraryActions } from '@/lib/library-context';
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
  const { user, isLoading: authLoading } = useAuth();
  return <NotificationsInbox key={authLoading ? 'loading' : `viewer:${user?.id ?? ''}`} signedIn={!!user} authLoading={authLoading} />;
}

function NotificationsInbox({ signedIn, authLoading }: { signedIn: boolean; authLoading: boolean }) {
  const insets = useSafeAreaInsets();
  const { refresh: refreshLibrary } = useLibraryActions();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingAction, setPendingAction] = useState<{ id: number; action: 'accept' | 'decline' } | null>(null);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState('');
  const [tagError, setTagError] = useState<{ id: number; message: string } | null>(null);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    if (authLoading || !signedIn) return;
    setLoading(true);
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
  }, [authLoading, signedIn]);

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
    if (!notifications.length || clearing || pendingAction) return;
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
    if (!item.reviewId || pendingAction || clearing) return;
    setPendingAction({ id: item.id, action });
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
      setPendingAction(null);
    }
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={notifications}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.lg,
            paddingBottom: insets.bottom + spacing.xxxl,
            paddingLeft: Math.max(spacing.xl, insets.left),
            paddingRight: Math.max(spacing.xl, insets.right),
          },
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
              {signedIn && notifications.length > 0 ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Clear all notifications"
                  accessibilityState={{ disabled: clearing || !!pendingAction, busy: clearing }}
                  haptic="selection"
                  hitSlop={4}
                  disabled={clearing || !!pendingAction}
                  onPress={() => void clearAll()}
                  style={[styles.clear, (clearing || !!pendingAction) && styles.disabled]}>
                  {clearing ? (
                    <ActivityIndicator size="small" color={colors.textSecondary} />
                  ) : (
                    <Ionicons name="trash-outline" size={14} color={colors.textSecondary} />
                  )}
                  <Text style={styles.clearText}>{clearing ? 'Clearing…' : 'Clear all'}</Text>
                </PressScale>
              ) : null}
            </View>
            <View style={styles.heading}>
              <Text style={styles.eyebrow}>Inbox</Text>
              <Text accessibilityRole="header" style={styles.title}>Notifications</Text>
              <Text style={styles.subtitle}>Review tags and release reminders.</Text>
            </View>
            {clearError || (loadError && notifications.length > 0) ? (
              <View style={styles.listFeedback}>
                <AuthFeedback message={clearError || loadError} />
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const actor = item.actor?.displayName ?? 'Someone';
          const release = item.type === 'release_reminder';
          const copy = release
            ? { title: item.title ?? 'Release reminder', body: item.body ?? '' }
            : { title: `${actor} tagged you in a review`, body: item.body ?? 'Share your take on it too.' };
          const metadata = release && item.releaseDate
            ? `${copy.body} Release date: ${new Date(`${item.releaseDate}T12:00:00`).toLocaleDateString()}.`
            : copy.body;
          const time = timeAgo(item.createdAt);
          const actionPending = pendingAction?.id === item.id ? pendingAction.action : null;
          const actionsDisabled = !!pendingAction || clearing;
          const summary = (
            <>
              {release ? (
                <View style={styles.releaseIcon}>
                  <Ionicons name="notifications-outline" size={18} color={colors.gold} />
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
                <Text style={styles.rowTitle}>{copy.title}</Text>
                {item.title && !release ? (
                  <Text style={styles.movie} numberOfLines={1}>
                    {item.title}
                  </Text>
                ) : null}
                {metadata ? <Text style={styles.meta}>{metadata}</Text> : null}
                <Text style={styles.time}>{time}</Text>
              </View>
              {!item.read ? <View style={styles.unread} /> : null}
              {item.movieId ? <Ionicons name="chevron-forward" size={16} color={colors.textFaint} /> : null}
            </>
          );

          return (
            <View style={styles.card}>
              {item.movieId ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={copy.title}
                  accessibilityHint={[!release && item.title, metadata, time, !item.read && 'Unread']
                    .filter(Boolean).join('. ')}
                  haptic="selection"
                  onPress={() => open(item)}
                  style={styles.row}>
                  {summary}
                </PressScale>
              ) : (
                <View style={styles.row}>{summary}</View>
              )}
              {tagError?.id === item.id ? (
                <View style={styles.tagError}><AuthFeedback message={tagError.message} /></View>
              ) : null}
              {item.type === 'review_tag' && item.tagStatus === 'pending' ? (
                <View style={styles.tagActions}>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel="Save to watchlist"
                    accessibilityState={{ busy: actionPending === 'accept', disabled: actionsDisabled }}
                    haptic="selection"
                    disabled={actionsDisabled}
                    onPress={() => void respond(item, 'accept')}
                    style={[styles.tagAccept, actionsDisabled && styles.disabled]}>
                    {actionPending === 'accept' ? (
                      <ActivityIndicator size="small" color={colors.ink} />
                    ) : (
                      <Text style={styles.tagAcceptText}>Save</Text>
                    )}
                  </PressScale>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss request"
                    accessibilityState={{ busy: actionPending === 'decline', disabled: actionsDisabled }}
                    haptic="selection"
                    disabled={actionsDisabled}
                    onPress={() => void respond(item, 'decline')}
                    style={[styles.tagDecline, actionsDisabled && styles.disabled]}>
                    {actionPending === 'decline' ? (
                      <ActivityIndicator size="small" color={colors.textSecondary} />
                    ) : (
                      <Text style={styles.tagDeclineText}>Dismiss</Text>
                    )}
                  </PressScale>
                </View>
              ) : null}
            </View>
          );
        }}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          authLoading || (signedIn && loading) ? (
            <NotificationsSkeleton />
          ) : loadError && signedIn ? (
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
              title={signedIn ? 'Nothing yet' : 'Sign in to see notifications'}
              body={
                signedIn
                  ? 'When someone tags you in a review or a release reminder arrives, it will show up here.'
                  : 'Notifications are tied to your Cineyra profile.'
              }
              actionLabel={signedIn ? undefined : 'Sign in'}
              onAction={signedIn ? undefined : () => router.replace('/sign-in?mode=signin')}
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  listFeedback: { paddingBottom: spacing.md },
  tagError: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  root: { flex: 1, backgroundColor: colors.ink },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  heading: { gap: spacing.sm, paddingVertical: spacing.xl },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 42, lineHeight: 44 },
  subtitle: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  clear: {
    minHeight: 44,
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
  disabled: { opacity: 0.55 },
  card: {
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    minHeight: 64,
  },
  releaseIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldTint,
  },
  rowText: { flex: 1, gap: spacing.xs },
  rowTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 },
  movie: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  meta: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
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
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  tagAccept: {
    paddingHorizontal: spacing.lg,
    minHeight: 44,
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
    paddingHorizontal: spacing.lg,
    minHeight: 44,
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
  separator: { height: spacing.sm },
  skeletonList: { paddingVertical: 8 },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  skeletonText: { flex: 1, gap: 5 },
});
