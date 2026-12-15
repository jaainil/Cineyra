import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/ui/empty-state';
import { ReviewCard } from '@/components/ui/review-card';
import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useTabVisited } from '@/hooks/use-tab-visited';
import { useTabScrollToTop } from '@/lib/tab-scroll';
import type { Review } from '@/types/movie';

export default function FeedScreen() {
  return useTabVisited() ? <FeedContent /> : null;
}

function FeedContent() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const feed = useApi<{ reviews: Review[] }>('/api/reviews?feed=1&limit=30');
  const listRef = useRef<React.ComponentRef<typeof FlatList<Review>>>(null);
  useTabScrollToTop('feed', listRef);
  const [refreshing, setRefreshing] = useState(false);
  const [extraReviews, setExtraReviews] = useState<Review[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [reachedEnd, setReachedEnd] = useState(false);
  const baseFirstId = useRef<number | null>(null);
  const [unread, setUnread] = useState(0);
  const [hidden, setHidden] = useState<Set<number>>(new Set());

  useFocusEffect(
    useCallback(() => {
      feed.refresh();
      if (user) {
        void api<{ count: number }>('/api/notifications?unread=1')
          .then((result) => setUnread(result.count))
          .catch(() => setUnread(0));
      } else {
        setUnread(0);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user])
  );

  async function onRefresh() {
    setRefreshing(true);
    await feed.refreshAndWait();
    setRefreshing(false);
  }

  const baseReviews = useMemo(() => feed.data?.reviews ?? [], [feed.data]);
  const firstId = baseReviews[0]?.id ?? null;
  useEffect(() => {
    if (baseFirstId.current === null) {
      baseFirstId.current = firstId;
      return;
    }
    if (baseFirstId.current !== firstId) {
      baseFirstId.current = firstId;
      setExtraReviews([]);
      setReachedEnd(false);
      setMoreError('');
    }
  }, [firstId]);

  const reviews = [...baseReviews, ...extraReviews].filter((review) => !hidden.has(review.id));

  const loadMore = useCallback(async () => {
    if (loadingMore || reachedEnd || !feed.data) return;
    setLoadingMore(true);
    setMoreError('');
    try {
      const offset = baseReviews.length + extraReviews.length;
      const page = await api<{ reviews: Review[] }>(
        `/api/reviews?feed=1&limit=30&offset=${offset}`,
      );
      const incoming = page.reviews ?? [];
      if (incoming.length < 30) setReachedEnd(true);
      setExtraReviews((previous) => {
        const seen = new Set([...baseReviews, ...previous].map((review) => review.id));
        return [...previous, ...incoming.filter((review) => !seen.has(review.id))];
      });
    } catch (error) {
      setMoreError(error instanceof Error ? error.message : 'Could not load more reviews.');
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, reachedEnd, feed.data, baseReviews, extraReviews]);

  return (
    <View style={styles.root}>
      <FlatList
        ref={listRef}
        data={reviews}
        keyExtractor={(review) => String(review.id)}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: (Platform.OS === 'web' ? insets.top : 0) + 10,
            paddingBottom: Platform.OS === 'web' ? 140 : spacing.xxl,
          },
        ]}
        contentInsetAdjustmentBehavior="always"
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
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <View>
                <Text style={styles.eyebrow}>Community reviews</Text>
                <Text style={styles.title}>The Reel</Text>
              </View>
              <View style={styles.headerActions}>
                {user ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Notifications"
                    onPress={() => router.push('/notifications')}
                    style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}>
                    <Ionicons name="notifications-outline" size={16} color={colors.gold} />
                    {unread > 0 ? <View style={styles.unreadDot} /> : null}
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Refresh reviews"
                  onPress={() => feed.refresh()}
                  style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}>
                  <Ionicons name="refresh" size={16} color={colors.gold} />
                </Pressable>
              </View>
            </View>
            <Text style={styles.subtitle}>
              Honest takes, quiet favourites and the films people can’t stop thinking about.
            </Text>

            {!user ? (
              <Pressable
                onPress={() => router.push('/sign-in')}
                style={({ pressed }) => [styles.joinCard, pressed && styles.pressed]}>
                <View style={styles.joinIcon}>
                  <Ionicons name="sparkles" size={16} color={colors.gold} />
                </View>
                <View style={styles.joinText}>
                  <Text style={styles.joinTitle}>Have something to say?</Text>
                  <Text style={styles.joinBody}>
                    Join the community and put your take on the record.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={15} color={colors.gold} />
              </Pressable>
            ) : (
              <Pressable
                onPress={() => router.push('/discover')}
                style={({ pressed }) => [styles.writeButton, pressed && styles.pressed]}>
                <Ionicons name="create-outline" size={14} color={colors.ink} />
                <Text style={styles.writeText}>Find a film to review</Text>
              </Pressable>
            )}

            {reviews.length > 0 ? (
              <View style={styles.listLabelRow}>
                <Text style={styles.listLabel}>Latest reviews</Text>
                <Text style={styles.listCount}>{reviews.length}</Text>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <ReviewCard
            review={item}
            onHidden={(id) => setHidden((previous) => new Set(previous).add(id))}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        onEndReachedThreshold={0.4}
        onEndReached={() => void loadMore()}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.gold} />
            </View>
          ) : moreError ? (
            <View style={styles.moreErrorWrap}>
              <Text accessibilityLiveRegion="polite" style={styles.moreErrorText}>{moreError}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry loading more reviews"
                onPress={() => void loadMore()}
                style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}>
                <Text style={styles.retryButtonText}>Try again</Text>
              </Pressable>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          feed.isLoading ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.gold} />
            </View>
          ) : feed.error && !feed.data ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="Couldn’t load The Reel"
              body={feed.error}
              actionLabel="Retry"
              onAction={feed.refresh}
            />
          ) : (
            <EmptyState
              icon="chatbubble-ellipses-outline"
              title="No reviews yet"
              body="Reviews from people you follow will appear here."
              actionLabel="Find a film"
              onAction={() => router.push('/discover')}
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingHorizontal: 20 },
  header: { gap: 12, paddingBottom: 16 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    letterSpacing: 1.5,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 31,
    letterSpacing: -0.2,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    maxWidth: 340,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  unreadDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.crimson,
  },
  refresh: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  joinCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(233,182,76,0.07)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.25)',
  },
  joinIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.12)',
  },
  joinText: { flex: 1, gap: 2 },
  joinTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  joinBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  writeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    justifyContent: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
  },
  writeText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  listLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: spacing.sm,
  },
  listLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  listCount: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  separator: { height: 12 },
  moreErrorWrap: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 16,
  },
  moreErrorText: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 12.5,
    textAlign: 'center',
  },
  retryButton: {
    minHeight: 38,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryButtonText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  loading: { paddingVertical: 60, alignItems: 'center' },
  pressed: { opacity: 0.7 },
});
