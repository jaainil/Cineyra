import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/ui/empty-state';
import { PressScale } from '@/components/ui/press-scale';
import { ReviewCard } from '@/components/ui/review-card';
import { Skeleton } from '@/components/ui/skeleton';
import { DURATION, EASE_OUT } from '@/constants/motion';
import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useTabVisited } from '@/hooks/use-tab-visited';
import { useTabScrollToTop } from '@/lib/tab-scroll';
import type { Review } from '@/types/movie';

const FEED_LAYOUT = LinearTransition.duration(DURATION.move).easing(EASE_OUT);

function FeedSeparator() {
  return <View style={styles.separator} />;
}

function FeedSkeleton() {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.skeletonList}>
      {[0, 1, 2].map((index) => (
        <View key={index} style={styles.skeletonCard}>
          <View style={styles.skeletonHeader}>
            <Skeleton width={30} height={30} radius={15} />
            <View style={styles.skeletonHeaderText}>
              <Skeleton width="42%" height={11} />
              <Skeleton width="30%" height={9} />
            </View>
            <Skeleton width={52} height={10} />
          </View>
          <View style={styles.skeletonBody}>
            <Skeleton width={56} height={84} radius={8} />
            <View style={styles.skeletonBodyText}>
              <Skeleton width="64%" height={12} />
              <Skeleton width="38%" height={9} />
              <Skeleton width="100%" height={10} />
              <Skeleton width="92%" height={10} />
              <Skeleton width="68%" height={10} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

export default function FeedScreen() {
  const visited = useTabVisited();
  const { user } = useAuth();
  // Paginated reviews and hidden items belong to a single viewer.
  return visited ? <FeedContent key={user?.id ?? 'guest'} /> : null;
}

function FeedContent() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const reducedMotion = useReducedMotion();
  const feed = useApi<{ reviews: Review[] }>('/api/reviews?feed=1&limit=30');
  const listRef = useRef<React.ComponentRef<typeof FlatList<Review>>>(null);
  useTabScrollToTop('feed', listRef);
  const [refreshing, setRefreshing] = useState(false);
  const [extraReviews, setExtraReviews] = useState<Review[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [reachedEnd, setReachedEnd] = useState(false);
  const baseFirstId = useRef<number | null>(null);
  const pageRequest = useRef<AbortController | null>(null);
  const pageOffset = useRef(0);
  const refreshingRef = useRef(false);
  const cancelPage = useCallback(() => {
    pageRequest.current?.abort();
    pageRequest.current = null;
  }, []);
  useEffect(() => cancelPage, [cancelPage]);
  const unreadQuery = useApi<{ count: number }>(user ? '/api/notifications?unread=1' : null);
  const unread = user ? (unreadQuery.data?.count ?? 0) : 0;
  const [hidden, setHidden] = useState<Set<number>>(new Set());

  useRefreshOnFocus(() => {
    feed.refresh();
    unreadQuery.refresh();
  }, user?.id);

  async function onRefresh() {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    cancelPage();
    pageOffset.current = 0;
    setLoadingMore(false);
    setRefreshing(true);
    setExtraReviews([]);
    setReachedEnd(false);
    setMoreError('');
    try {
      await feed.refreshAndWait();
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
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
      cancelPage();
      pageOffset.current = 0;
      setLoadingMore(false);
      setExtraReviews([]);
      setReachedEnd(false);
      setMoreError('');
    }
  }, [firstId, cancelPage]);

  const reviews = useMemo(() => {
    const seen = new Set<number>();
    return [...baseReviews, ...extraReviews].filter((review) => {
      if (seen.has(review.id) || hidden.has(review.id)) return false;
      seen.add(review.id);
      return true;
    });
  }, [baseReviews, extraReviews, hidden]);

  const hideReview = useCallback((id: number) => {
    setHidden((previous) => new Set(previous).add(id));
  }, []);

  const loadMore = useCallback(async () => {
    if (pageRequest.current || refreshingRef.current || reachedEnd || !feed.data) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoadingMore(true);
    setMoreError('');
    try {
      const offset = baseReviews.length + pageOffset.current;
      const page = await api<{ reviews: Review[] }>(
        `/api/reviews?feed=1&limit=30&offset=${offset}`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      const incoming = page.reviews ?? [];
      // Advance by server rows, not by the deduplicated visible count.
      pageOffset.current += incoming.length;
      if (incoming.length < 30) setReachedEnd(true);
      setExtraReviews((previous) => {
        const seen = new Set([...baseReviews, ...previous].map((review) => review.id));
        return [...previous, ...incoming.filter((review) => {
          if (seen.has(review.id)) return false;
          seen.add(review.id);
          return true;
        })];
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        setMoreError(error instanceof Error ? error.message : 'Could not load more reviews.');
      }
    } finally {
      if (pageRequest.current === controller) {
        pageRequest.current = null;
        setLoadingMore(false);
      }
    }
  }, [reachedEnd, feed.data, baseReviews]);

  return (
    <View style={styles.root}>
      <Animated.FlatList
        ref={listRef}
        data={reviews}
        itemLayoutAnimation={reducedMotion ? undefined : FEED_LAYOUT}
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
                <Text accessibilityRole="header" style={styles.title}>The Reel</Text>
              </View>
              <View style={styles.headerActions}>
                {user ? (
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
                    haptic="selection"
                    hitSlop={4}
                    onPress={() => router.push('/notifications')}
                    style={styles.refresh}>
                    <Ionicons name="notifications-outline" size={16} color={colors.gold} />
                    {unread > 0 ? <View style={styles.unreadDot} /> : null}
                  </PressScale>
                ) : null}
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={refreshing ? 'Refreshing reviews' : 'Refresh reviews'}
                  accessibilityState={{ busy: refreshing, disabled: refreshing }}
                  haptic="selection"
                  hitSlop={4}
                  disabled={refreshing}
                  onPress={() => void onRefresh()}
                  style={styles.refresh}>
                  {refreshing ? (
                    <ActivityIndicator size="small" color={colors.gold} />
                  ) : (
                    <Ionicons name="refresh" size={16} color={colors.gold} />
                  )}
                </PressScale>
              </View>
            </View>
            <Text style={styles.subtitle}>
              Honest takes, quiet favourites and the films people can’t stop thinking about.
            </Text>

            {!user ? (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Have something to say? Join the community"
                haptic="selection"
                onPress={() => router.push('/sign-in')}
                style={styles.joinCard}>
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
              </PressScale>
            ) : (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Find a film to review"
                haptic="selection"
                hitSlop={4}
                onPress={() => router.push('/discover')}
                containerStyle={styles.writeButtonWrap}
                style={styles.writeButton}>
                <Ionicons name="create-outline" size={14} color={colors.ink} />
                <Text style={styles.writeText}>Find a film to review</Text>
              </PressScale>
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
            onHidden={hideReview}
          />
        )}
        ItemSeparatorComponent={FeedSeparator}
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
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Retry loading more reviews"
                haptic="selection"
                hitSlop={4}
                onPress={() => void loadMore()}
                style={styles.retryButton}>
                <Text style={styles.retryButtonText}>Try again</Text>
              </PressScale>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          feed.isLoading ? (
            <FeedSkeleton />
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
  writeButtonWrap: { alignSelf: 'flex-start' },
  writeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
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
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 16,
    lineHeight: 20,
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
    minHeight: 44,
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
  skeletonList: { gap: 12 },
  skeletonCard: {
    padding: 12,
    gap: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  skeletonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  skeletonHeaderText: { flex: 1, gap: 5 },
  skeletonBody: {
    flexDirection: 'row',
    gap: 10,
  },
  skeletonBodyText: { flex: 1, gap: 6, paddingTop: 2 },
});
