import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/ui/empty-state';
import { Chip } from '@/components/ui/chip';
import { DiscoveryScreen, discoveryStyles } from '@/components/ui/discovery-screen';
import { LibraryCard } from '@/components/ui/library-card';
import { PressScale } from '@/components/ui/press-scale';
import { ReviewCard } from '@/components/ui/review-card';
import { PosterGridSkeleton, Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, radius } from '@/constants/tokens';
import { useLibrary } from '@/lib/library-context';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { useAccountData } from '@/lib/account-data';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { Review } from '@/types/movie';

type Segment = 'watchlist' | 'watched' | 'favorites';

const SEGMENTS: Record<
  Segment,
  {
    title: string;
    emptyTitle: string;
    emptyBody: string;
    icon: keyof typeof Ionicons.glyphMap;
  }
> = {
  watchlist: {
    title: 'Watchlist',
    emptyTitle: 'Your watchlist is empty',
    emptyBody: 'Titles you save will appear here.',
    icon: 'bookmark-outline',
  },
  watched: {
    title: 'Watched',
    emptyTitle: 'Nothing watched yet',
    emptyBody: 'Mark a film or series as watched and it will live here.',
    icon: 'checkmark-circle-outline',
  },
  favorites: {
    title: 'Favourites',
    emptyTitle: 'No favourites yet',
    emptyBody: 'Tap the heart on a film or series to save it here.',
    icon: 'heart-outline',
  },
};

function param(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

const GRID_GAP = 12;
const GRID_ROW_GAP = 16;

export default function LibrarySheetScreen() {
  const { segment: segmentParam } = useLocalSearchParams<{ segment?: string }>();
  const requested = param(segmentParam);
  return requested === 'reviews' ? <ReviewsSheet /> : <MoviesSheet requested={requested} />;
}

function ReviewsSkeleton() {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.reviewsSkeleton}>
      {[0, 1].map((index) => (
        <View key={index} style={styles.reviewsSkeletonCard}>
          <View style={styles.reviewsSkeletonHeader}>
            <Skeleton width={30} height={30} radius={15} />
            <Skeleton width="45%" height={11} />
          </View>
          <View style={styles.reviewsSkeletonBody}>
            <Skeleton width={56} height={84} radius={8} />
            <View style={styles.reviewsSkeletonLines}>
              <Skeleton width="64%" height={12} />
              <Skeleton width="100%" height={10} />
              <Skeleton width="88%" height={10} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

function ReviewsSheet() {
  const { user, isLoading: authLoading } = useAuth();
  if (authLoading) {
    return <DiscoveryScreen title="Your reviews"><ReviewsSkeleton /></DiscoveryScreen>;
  }
  if (!user) {
    return (
      <DiscoveryScreen title="Your reviews">
        <LibrarySignIn />
      </DiscoveryScreen>
    );
  }
  return <AccountReviews key={user.id} />;
}

function LibrarySignIn() {
  return (
    <EmptyState
      compact
      icon="person-outline"
      title="Sign in to see your library"
      body="Your saved titles and reviews are tied to your Cineyra profile."
      actionLabel="Sign in"
      onAction={() => router.replace('/sign-in?mode=signin')}
    />
  );
}

function AccountReviews() {
  const { profile, profileLoading, profileError, refreshProfile } = useAccountData();
  const [more, setMore] = useState<Review[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [exhausted, setExhausted] = useState(false);
  const reviews = [...new Map([...(profile?.reviews ?? []), ...more].map((review) => [review.id, review])).values()];

  async function loadMore() {
    setLoading(true);
    setError('');
    try {
      const result = await api<{ reviews: Review[] }>(`/api/reviews?author=me&offset=${reviews.length}`);
      // An empty page means the list shrank underneath us; stop asking for
      // the same offset forever.
      if (!result.reviews?.length) setExhausted(true);
      setMore((previous) => [...previous, ...(result.reviews ?? [])]);
    } catch {
      setError('Could not load more reviews. Try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <DiscoveryScreen title="Your reviews">
      {reviews.map((review) => <ReviewCard key={review.id} review={review} />)}
      {!reviews.length ? (
        profileLoading ? (
          <ReviewsSkeleton />
        ) : profileError ? (
          <EmptyState
            compact
            icon="cloud-offline-outline"
            title="Couldn’t load your reviews"
            body={profileError}
            actionLabel="Retry"
            onAction={refreshProfile}
          />
        ) : (
          <EmptyState
            compact
            icon="create-outline"
            title="No reviews yet"
            body="Your published reviews will appear here."
          />
        )
      ) : null}
      {!exhausted && reviews.length < (profile?.stats.reviews ?? 0) && (
        <Chip
          label={loading ? 'Loading…' : 'Load more'}
          disabled={loading}
          haptic
          onPress={() => void loadMore()}
        />
      )}
      {!!error ? (
        <View style={styles.reviewLoadError}>
          <Text accessibilityLiveRegion="polite" style={discoveryStyles.error}>{error}</Text>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Retry loading more reviews"
            haptic="selection"
            hitSlop={6}
            onPress={() => void loadMore()}
            style={styles.retryInline}>
            <Text style={styles.retryInlineText}>Try again</Text>
          </PressScale>
        </View>
      ) : null}
    </DiscoveryScreen>
  );
}

function MoviesSheet({ requested }: { requested: string }) {
  const segment: Segment =
    requested === 'watched' || requested === 'favorites' ? requested : 'watchlist';
  const config = SEGMENTS[segment];

  const insets = useSafeAreaInsets();
  const { width } = useLayoutDimensions();
  const { user, isLoading: authLoading } = useAuth();
  const { entries, refresh, isLoading, loadError } = useLibrary();
  const [refreshing, setRefreshing] = useState(false);

  const list = useMemo(() => {
    if (authLoading || !user) return [];
    const all = Object.values(entries);
    if (segment === 'watched') return all.filter((entry) => entry.status === 'watched');
    if (segment === 'favorites') return all.filter((entry) => entry.favorite);
    return all.filter((entry) => entry.status === 'watchlist');
  }, [authLoading, entries, segment, user]);

  const columns = width > 1000 ? 5 : width > 700 ? 4 : width < 360 ? 2 : 3;
  const cardWidth =
    Math.max(96, (Math.min(width, 1100) - 40 - GRID_GAP * (columns - 1)) / columns);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <View style={styles.root}>
      <View style={[styles.sheet, { paddingTop: Math.max(insets.top, 16) }]}>
        <View style={styles.handle} />
        <View style={styles.topBar}>
          <View style={styles.heading}>
            <Text style={styles.eyebrow}>Your library</Text>
            <Text accessibilityRole="header" style={styles.title}>{config.title}</Text>
          </View>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Close"
            haptic="selection"
            hitSlop={10}
            onPress={() => router.back()}
            style={styles.close}>
            <Ionicons name="close" size={20} color={colors.text} />
          </PressScale>
        </View>

        {list.length ? (
          <Text style={styles.count}>
            {list.length} {list.length === 1 ? 'title' : 'titles'}
            {isLoading ? ' · syncing' : ''}
          </Text>
        ) : null}

        <FlatList
          key={`sheet-${columns}`}
          data={list}
          numColumns={columns}
          keyExtractor={(item) => `${item.mediaType}:${item.movieId}`}
          columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 40 }]}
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
          renderItem={({ item }) => (
            <LibraryCard entry={item} width={cardWidth} />
          )}
          ListEmptyComponent={
            authLoading || isLoading ? (
              <PosterGridSkeleton
                cardWidth={cardWidth}
                gap={GRID_GAP}
                rowGap={GRID_ROW_GAP}
                count={columns * 2}
              />
            ) : !user ? (
              <LibrarySignIn />
            ) : loadError ? (
              <EmptyState
                compact
                icon="cloud-offline-outline"
                title="Couldn’t sync your library"
                body={loadError}
                actionLabel="Retry"
                onAction={() => void refresh()}
              />
            ) : (
              <EmptyState
                compact
                icon={config.icon}
                title={config.emptyTitle}
                body={config.emptyBody}
                actionLabel="Discover titles"
                onAction={() => {
                  router.back();
                  router.push('/discover');
                }}
              />
            )
          }
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  sheet: {
    flex: 1,
    paddingHorizontal: 20,
    backgroundColor: colors.ink,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginBottom: 12,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  heading: { flex: 1, gap: 3 },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -0.2,
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    marginBottom: 4,
  },
  count: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 4,
    marginBottom: 12,
  },
  gridRow: {
    columnGap: GRID_GAP,
    alignItems: 'flex-start',
  },
  list: { rowGap: GRID_ROW_GAP },
  reviewsSkeleton: { gap: 12 },
  reviewsSkeletonCard: {
    padding: 12,
    gap: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  reviewsSkeletonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  reviewsSkeletonBody: {
    flexDirection: 'row',
    gap: 10,
  },
  reviewsSkeletonLines: { flex: 1, gap: 6, paddingTop: 2 },
  reviewLoadError: { gap: 8, alignItems: 'flex-start' },
  retryInline: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryInlineText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
});
