import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/ui/empty-state';
import { Chip } from '@/components/ui/chip';
import { DiscoveryScreen, discoveryStyles } from '@/components/ui/discovery-screen';
import { LibraryCard } from '@/components/ui/library-card';
import { PressScale } from '@/components/ui/press-scale';
import { ReviewCard } from '@/components/ui/review-card';
import { PosterGridSkeleton } from '@/components/ui/skeleton';
import { colors, fonts, radius } from '@/constants/tokens';
import { useLibrary } from '@/lib/library-context';
import { useAccountData } from '@/lib/account-data';
import { api } from '@/lib/api';
import type { Review } from '@/types/movie';

type Segment = 'watchlist' | 'watched' | 'favorites';

const SEGMENTS: Record<
  Segment,
  {
    eyebrow: string;
    title: string;
    emptyTitle: string;
    emptyBody: string;
    icon: keyof typeof Ionicons.glyphMap;
  }
> = {
  watchlist: {
    eyebrow: 'Saved for later',
    title: 'Watchlist',
    emptyTitle: 'Your watchlist is empty',
    emptyBody: 'Titles you save will appear here.',
    icon: 'bookmark-outline',
  },
  watched: {
    eyebrow: 'Viewing history',
    title: 'Watched',
    emptyTitle: 'Nothing watched yet',
    emptyBody: 'Mark a film as watched and it will live here.',
    icon: 'checkmark-circle-outline',
  },
  favorites: {
    eyebrow: 'Favourites',
    title: 'Favourites',
    emptyTitle: 'No favourites yet',
    emptyBody: 'Tap the heart on a film to save it here.',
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

function ReviewsSheet() {
  const { profile, profileLoading, profileError } = useAccountData();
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
      {!reviews.length && (
        <Text style={discoveryStyles.body}>
          {profileLoading ? 'Loading reviews…' : profileError ?? 'Your published reviews will appear here.'}
        </Text>
      )}
      {!exhausted && reviews.length < (profile?.stats.reviews ?? 0) && (
        <Chip label={loading ? 'Loading…' : 'Load more'} disabled={loading} onPress={() => void loadMore()} />
      )}
      {!!error && <Text style={discoveryStyles.error}>{error}</Text>}
    </DiscoveryScreen>
  );
}

function MoviesSheet({ requested }: { requested: string }) {
  const segment: Segment =
    requested === 'watched' || requested === 'favorites' ? requested : 'watchlist';
  const config = SEGMENTS[segment];

  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { entries, refresh, isLoading } = useLibrary();
  const [refreshing, setRefreshing] = useState(false);

  const all = useMemo(() => Object.values(entries), [entries]);
  const list = useMemo(() => {
    if (segment === 'watched') return all.filter((entry) => entry.status === 'watched');
    if (segment === 'favorites') return all.filter((entry) => entry.favorite);
    return all.filter((entry) => entry.status === 'watchlist');
  }, [all, segment]);

  const columns = width > 1000 ? 5 : width > 700 ? 4 : width < 360 ? 2 : 3;
  const cardWidth =
    Math.max(96, (Math.min(width, 1100) - 40 - GRID_GAP * (columns - 1)) / columns);

  async function onRefresh() {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }

  return (
    <View style={styles.root}>
      <View style={[styles.sheet, { paddingTop: Math.max(insets.top, 16) }]}>
        <View style={styles.handle} />
        <View style={styles.topBar}>
          <View style={styles.heading}>
            <Text style={styles.eyebrow}>{config.eyebrow}</Text>
            <Text style={styles.title}>{config.title}</Text>
          </View>
          <PressScale
            accessibilityLabel="Close"
            haptic="selection"
            hitSlop={10}
            onPress={() => router.back()}
            style={styles.close}>
            <Ionicons name="close" size={20} color={colors.text} />
          </PressScale>
        </View>

        <Text style={styles.count}>
          {list.length} {list.length === 1 ? 'title' : 'titles'}
          {isLoading ? ' · syncing' : ''}
        </Text>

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
            <LibraryCard
              entry={item}
              width={cardWidth}
              onPress={() => router.push(
                item.mediaType === 'tv' ? `/tv/${item.movieId}` : `/movie/${item.movieId}`
              )}
            />
          )}
          ListEmptyComponent={
            isLoading && !all.length ? (
              <PosterGridSkeleton
                cardWidth={cardWidth}
                gap={GRID_GAP}
                rowGap={GRID_ROW_GAP}
                count={columns * 2}
              />
            ) : (
              <EmptyState
                compact
                icon={config.icon}
                title={config.emptyTitle}
                body={config.emptyBody}
                actionLabel="Browse films"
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
  heading: { flex: 1, gap: 2 },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 1.6,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 31,
    letterSpacing: -0.2,
  },
  close: {
    width: 38,
    height: 38,
    borderRadius: 19,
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
    fontSize: 11.5,
    marginTop: 4,
    marginBottom: 12,
  },
  gridRow: {
    columnGap: GRID_GAP,
    alignItems: 'flex-start',
  },
  list: { rowGap: GRID_ROW_GAP },
  pressed: { opacity: 0.7 },
});
