import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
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

import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { PressScale } from '@/components/ui/press-scale';
import { ReviewCard } from '@/components/ui/review-card';
import { SegmentedTabs, type SegmentedTab } from '@/components/ui/segmented-tabs';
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

type ReelView = 'latest' | 'loved' | 'rated';

const REEL_VIEWS: SegmentedTab<ReelView>[] = [
  { key: 'latest', label: 'Latest' },
  { key: 'loved', label: 'Most loved' },
  { key: 'rated', label: 'Top rated' },
];

const VIEW_TITLES: Record<ReelView, string> = {
  latest: 'Fresh takes',
  loved: 'Most loved',
  rated: 'Top rated',
};

function compactCount(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
  if (value >= 10_000) return `${Math.round(value / 1000)}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

function FeedSeparator() {
  return <View style={styles.separator} />;
}

function FeedSkeleton() {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.skeletonList}>
      {[0, 1].map((index) => (
        <View key={index} style={styles.skeletonCard}>
          <View style={styles.skeletonHeader}>
            <Skeleton width={34} height={34} radius={17} />
            <View style={styles.skeletonHeaderText}>
              <Skeleton width="40%" height={11} />
              <Skeleton width="30%" height={9} />
            </View>
            <Skeleton width={46} height={22} radius={11} />
          </View>
          <View style={styles.skeletonBody}>
            <Skeleton width={82} height={122} radius={11} />
            <View style={styles.skeletonBodyText}>
              <Skeleton width="34%" height={9} />
              <Skeleton width="70%" height={20} />
              <Skeleton width="100%" height={10} />
              <Skeleton width="94%" height={10} />
              <Skeleton width="76%" height={10} />
              <Skeleton width="58%" height={10} />
            </View>
          </View>
          <View style={styles.skeletonFooter}>
            <Skeleton width={68} height={30} radius={15} />
            <Skeleton width={72} height={10} />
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
  const { user, isLoading: authLoading } = useAuth();
  const reducedMotion = useReducedMotion();
  const feed = useApi<{ reviews: Review[] }>('/api/reviews?feed=1&limit=30');
  const listRef = useRef<React.ComponentRef<typeof FlatList<Review>>>(null);
  useTabScrollToTop('feed', listRef);
  const [refreshing, setRefreshing] = useState(false);
  const [view, setView] = useState<ReelView>('latest');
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
    if (feed.isLoading || refreshingRef.current) return;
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

  const visibleReviews = useMemo(() => {
    if (view === 'latest') return reviews;
    const sorted = [...reviews];
    if (view === 'loved') {
      sorted.sort(
        (a, b) =>
          b.likeCount - a.likeCount ||
          Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
          b.id - a.id,
      );
    } else {
      sorted.sort(
        (a, b) => b.rating - a.rating || b.likeCount - a.likeCount || b.id - a.id,
      );
    }
    return sorted;
  }, [reviews, view]);

  const stats = useMemo(
    () => ({
      reviews: reviews.length,
      titles: new Set(reviews.map((review) => `${review.mediaType}:${review.movieId}`)).size,
      likes: reviews.reduce((sum, review) => sum + review.likeCount, 0),
    }),
    [reviews],
  );

  const hideReview = useCallback((id: number) => {
    setHidden((previous) => new Set(previous).add(id));
  }, []);

  const loadMore = useCallback(async () => {
    if (pageRequest.current || refreshingRef.current || reachedEnd || baseReviews.length < 30) return;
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
  }, [reachedEnd, baseReviews]);

  return (
    <View style={styles.root}>
      <Animated.FlatList
        ref={listRef}
        data={visibleReviews}
        itemLayoutAnimation={reducedMotion ? undefined : FEED_LAYOUT}
        keyExtractor={(review) => String(review.id)}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: (Platform.OS === 'web' ? insets.top : 0) + 12,
            paddingBottom: Platform.OS === 'web' ? 140 : spacing.xxl + 24,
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
            <LinearGradient
              pointerEvents="none"
              colors={[colors.goldTint, colors.goldWash, 'transparent']}
              locations={[0, 0.45, 1]}
              style={styles.headerWash}
            />
            <Text style={styles.eyebrow}>Community reviews</Text>
            <View style={styles.titleRow}>
              <Text accessibilityRole="header" style={styles.title}>
                The <Text style={styles.titleAccent}>Reel</Text>
              </Text>
              <View style={styles.headerActions}>
                {user ? (
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={
                      unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'
                    }
                    haptic="selection"
                    hitSlop={4}
                    onPress={() => router.push('/notifications')}
                    style={styles.iconButton}>
                    <Ionicons name="notifications-outline" size={17} color={colors.text} />
                    {unread > 0 ? (
                      <View style={styles.unreadBadge}>
                        <Text style={styles.unreadBadgeText}>
                          {unread > 9 ? '9+' : unread}
                        </Text>
                      </View>
                    ) : null}
                  </PressScale>
                ) : null}
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={feed.isLoading || refreshing ? 'Loading reviews' : 'Refresh reviews'}
                  accessibilityState={{ busy: feed.isLoading || refreshing, disabled: feed.isLoading || refreshing }}
                  haptic="selection"
                  hitSlop={4}
                  disabled={feed.isLoading || refreshing}
                  onPress={() => void onRefresh()}
                  style={styles.iconButton}>
                  {feed.isLoading || refreshing ? (
                    <ActivityIndicator size="small" color={colors.gold} />
                  ) : (
                    <Ionicons name="refresh" size={16} color={colors.text} />
                  )}
                </PressScale>
              </View>
            </View>
            <Text style={styles.subtitle}>
              Read what others are watching and what they thought of it.
            </Text>

            {feed.error && reviews.length > 0 ? (
              <View style={styles.moreErrorWrap}>
                <Text accessibilityLiveRegion="polite" style={styles.moreErrorText}>
                  Couldn’t refresh reviews. Showing previously loaded reviews.
                </Text>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Retry refreshing reviews"
                  haptic="selection"
                  onPress={() => void onRefresh()}
                  style={styles.retryButton}>
                  <Text style={styles.retryButtonText}>Try again</Text>
                </PressScale>
              </View>
            ) : null}

            {reviews.length > 0 ? (
              <View style={styles.pulseStrip}>
                <View style={styles.pulseItem}>
                  <Text style={styles.pulseValue}>{compactCount(stats.reviews)}</Text>
                  <Text style={styles.pulseLabel}>Reviews</Text>
                </View>
                <View style={styles.pulseDivider} />
                <View style={styles.pulseItem}>
                  <Text style={styles.pulseValue}>{compactCount(stats.titles)}</Text>
                  <Text style={styles.pulseLabel}>Titles</Text>
                </View>
                <View style={styles.pulseDivider} />
                <View style={styles.pulseItem}>
                  <Text style={styles.pulseValue}>{compactCount(stats.likes)}</Text>
                  <Text style={styles.pulseLabel}>Likes</Text>
                </View>
              </View>
            ) : null}

            {authLoading ? null : !user ? (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Have something to say? Join the community"
                haptic="selection"
                onPress={() => router.push('/sign-in')}
                style={styles.joinCard}>
                <View style={styles.joinIcon}>
                  <Ionicons name="sparkles" size={17} color={colors.gold} />
                </View>
                <View style={styles.joinText}>
                  <Text style={styles.joinTitle}>Have something to say?</Text>
                  <Text style={styles.joinBody}>
                    Join the community and put your take on the record.
                  </Text>
                </View>
                <View style={styles.joinArrow}>
                  <Ionicons name="arrow-forward" size={14} color={colors.ink} />
                </View>
              </PressScale>
            ) : (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Write a review. Find a film to review"
                haptic="selection"
                onPress={() => router.push('/discover')}
                style={styles.composeCard}>
                <Avatar name={user.name || user.email} seed={user.id} size={36} />
                <View style={styles.joinText}>
                  <Text style={styles.joinTitle}>What did you watch?</Text>
                  <Text style={styles.joinBody}>Put your take on the record in the Reel.</Text>
                </View>
                <View style={styles.composeIcon}>
                  <Ionicons name="create-outline" size={16} color={colors.ink} />
                </View>
              </PressScale>
            )}

            {reviews.length > 0 ? (
              <>
                <SegmentedTabs
                  tabs={REEL_VIEWS}
                  active={view}
                  onChange={setView}
                  style={styles.tabs}
                />
                <View style={styles.listLabelRow}>
                  <Text style={styles.listLabel}>{VIEW_TITLES[view]}</Text>
                  <View style={styles.listCountPill}>
                    <Text style={styles.listCount}>{visibleReviews.length}</Text>
                  </View>
                </View>
              </>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <ReviewCard
            review={item}
            variant="reel"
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
              <Text accessibilityLiveRegion="polite" style={styles.moreErrorText}>
                {moreError}
              </Text>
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
          ) : reachedEnd && reviews.length > 0 ? (
            <View style={styles.endCap}>
              <View style={styles.endLine} />
              <Text style={styles.endText}>You’re all caught up</Text>
              <View style={styles.endLine} />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          feed.isLoading ? (
            <FeedSkeleton />
          ) : feed.error ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="Couldn’t load The Reel"
              body={feed.error}
              actionLabel="Retry"
              onAction={() => void onRefresh()}
            />
          ) : loadingMore || moreError ? undefined : (
            <EmptyState
              icon="chatbubble-ellipses-outline"
              title="The Reel is quiet"
              body="New community reviews will appear here."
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
  header: { gap: 14, paddingBottom: 18, overflow: 'visible' },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  headerWash: {
    position: 'absolute',
    top: -90,
    left: -20,
    right: -20,
    height: 280,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 42,
    lineHeight: 46,
    letterSpacing: -0.4,
  },
  titleAccent: {
    color: colors.gold,
    fontFamily: fonts.displayItalic,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    maxWidth: 340,
    marginTop: -6,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  unreadBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.crimson,
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
  unreadBadgeText: {
    color: colors.white,
    fontFamily: fonts.bold,
    fontSize: 8.5,
  },
  pulseStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: radius.xl,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  pulseItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  pulseValue: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 25,
    lineHeight: 28,
    fontVariant: ['tabular-nums'],
  },
  pulseLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10.5,
    letterSpacing: 0.2,
  },
  pulseDivider: {
    width: StyleSheet.hairlineWidth,
    height: 26,
    backgroundColor: colors.border,
  },
  joinCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: radius.xl,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  composeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: radius.xl,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  joinIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldTint,
  },
  composeIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  joinArrow: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  joinText: { flex: 1, gap: 2 },
  joinTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  joinBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  tabs: { marginTop: 2 },
  listLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 2,
  },
  listLabel: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 24,
  },
  listCountPill: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldTint,
  },
  listCount: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 10.5,
  },
  separator: { height: 14 },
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
  loading: { paddingVertical: 40, alignItems: 'center' },
  endCap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 26,
    paddingHorizontal: 8,
  },
  endLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  endText: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  skeletonList: { gap: 14 },
  skeletonCard: {
    padding: 16,
    gap: 13,
    borderRadius: radius.xl,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  skeletonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  skeletonHeaderText: { flex: 1, gap: 5 },
  skeletonBody: {
    flexDirection: 'row',
    gap: 13,
  },
  skeletonBodyText: { flex: 1, gap: 7, paddingTop: 2 },
  skeletonFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
