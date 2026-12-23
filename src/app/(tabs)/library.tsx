import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { AuthWall } from '@/components/ui/auth-wall';
import { EmptyState } from '@/components/ui/empty-state';
import { LibraryCard } from '@/components/ui/library-card';
import { PressScale } from '@/components/ui/press-scale';
import { SegmentedTabs } from '@/components/ui/segmented-tabs';
import { PosterGridSkeleton } from '@/components/ui/skeleton';
import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { useAuth } from '@/lib/auth-context';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus';
import { useTabVisited } from '@/hooks/use-tab-visited';
import type { LibraryEntry } from '@/types/movie';
import { useLibrary } from '@/lib/library-context';
import { useTabScrollToTop } from '@/lib/tab-scroll';

type Segment = 'watchlist' | 'watched' | 'favorites';
type KindFilter = 'all' | 'movie' | 'tv';

const SEGMENTS: { key: Segment; label: string }[] = [
  { key: 'watchlist', label: 'Watchlist' },
  { key: 'watched', label: 'Watched' },
  { key: 'favorites', label: 'Favourites' },
];

const KINDS: { key: KindFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'movie', label: 'Films' },
  { key: 'tv', label: 'Series' },
];

/** Same poster grid rhythm as Discover: tighter across columns, roomier under the meta. */
const GRID_GAP = 12;
const GRID_ROW_GAP = 16;

function GridRowSeparator() {
  return <View style={styles.gridRowGap} />;
}

export default function LibraryScreen() {
  return useTabVisited() ? <LibraryContent /> : null;
}

function LibraryContent() {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useLayoutDimensions();
  const [containerWidth, setContainerWidth] = useState<number>();
  const width = containerWidth ?? windowWidth;
  const { entries, refresh, refreshIfStale, isLoading, loadError } = useLibrary();
  const { segment: segmentParam } = useLocalSearchParams<{ segment?: string }>();
  const requestedSegment = Array.isArray(segmentParam) ? segmentParam[0] : segmentParam;
  const segment: Segment = SEGMENTS.some((item) => item.key === requestedSegment)
    ? (requestedSegment as Segment)
    : 'watchlist';
  const listRef = useRef<React.ComponentRef<typeof FlatList<LibraryEntry>>>(null);
  useTabScrollToTop('library', listRef);
  const [refreshing, setRefreshing] = useState(false);
  const [kind, setKind] = useState<KindFilter>('all');

  useRefreshOnFocus(() => {
    void refreshIfStale();
  }, user?.id);

  const all = useMemo(() => Object.values(entries), [entries]);
  const scoped = useMemo(
    () => (kind === 'all' ? all : all.filter((entry) => entry.mediaType === kind)),
    [all, kind]
  );

  const { watched, watchlist, favorites, average } = useMemo(() => {
    const watched = scoped.filter((entry) => entry.status === 'watched');
    const watchlist = scoped.filter((entry) => entry.status === 'watchlist');
    const favorites = scoped.filter((entry) => entry.favorite);
    const rated = watched.filter((entry) => entry.rating !== null);
    const average = rated.length
      ? rated.reduce((sum, entry) => sum + (entry.rating ?? 0), 0) / rated.length : 0;
    return { watched, watchlist, favorites, average };
  }, [scoped]);

  const list =
    segment === 'watchlist' ? watchlist : segment === 'watched' ? watched : favorites;
  const otherKindOnShelf = !list.length && kind !== 'all' && all.some((entry) =>
    segment === 'favorites' ? entry.favorite : entry.status === segment);

  const columns = width > 1000 ? 5 : width > 700 ? 4 : width < 360 ? 2 : 3;
  const horizontalPadding = 20;
  const available =
    Math.min(width, 1100) - horizontalPadding * 2 - GRID_GAP * (columns - 1);
  const cardWidth = Math.max(96, available / columns);

  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [kind, segment]);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }

  if (!user) {
    return (
      <AuthWall
        title="Your watchlist, watched films and ratings."
        subtitle="Save titles for later, mark them watched, and rate each one out of 10."
        bullets={[
          'Watchlist and viewing history in one place',
          'Ratings out of 10, favourites, and a diary by date',
          'Reviews you can publish or keep private',
        ]}
      />
    );
  }

  return (
    <View
      style={styles.root}
      onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width)}>
      <FlatList
        ref={listRef}
        key={`library-${columns}`}
        data={list}
        numColumns={columns}
        keyExtractor={(item) => `${item.mediaType}:${item.movieId}`}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: (Platform.OS === 'web' ? insets.top : 0) + 10,
            paddingBottom: Platform.OS === 'web' ? 140 : spacing.xxl,
          },
        ]}
        contentInsetAdjustmentBehavior="always"
        columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
        ItemSeparatorComponent={columns > 1 ? GridRowSeparator : undefined}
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
              <View style={styles.titleBlock}>
                <Text style={styles.eyebrow}>Your cinema diary</Text>
                <Text accessibilityRole="header" style={styles.title}>Library</Text>
              </View>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Open your profile"
                haptic="selection"
                style={styles.profileButton}
                onPress={() => router.push('/profile')}>
                <Avatar name={user.name || user.email} seed={user.id} size={34} />
              </PressScale>
            </View>
            <SegmentedTabs tabs={KINDS} active={kind} onChange={setKind} />

            <View style={styles.stats}>
              <Stat
                value={watched.length}
                label="Watched"
                active={segment === 'watched'}
                onPress={() => router.setParams({ segment: 'watched' })}
              />
              <View style={styles.statDivider} />
              <Stat
                value={watchlist.length}
                label="Watchlist"
                active={segment === 'watchlist'}
                onPress={() => router.setParams({ segment: 'watchlist' })}
              />
              <View style={styles.statDivider} />
              <Stat
                value={favorites.length}
                label="Favourites"
                active={segment === 'favorites'}
                onPress={() => router.setParams({ segment: 'favorites' })}
              />
              <View style={styles.statDivider} />
              <Stat value={average ? average.toFixed(1) : '—'} label="Avg rating" accent />
            </View>

            <SegmentedTabs
              tabs={SEGMENTS}
              active={segment}
              onChange={(next) => router.setParams({ segment: next })}
            />

            {list.length > 0 ? (
              <Text style={styles.count}>
                {list.length} {list.length === 1 ? 'title' : 'titles'}
                {isLoading ? ' · syncing' : ''}
              </Text>
            ) : isLoading && !all.length ? (
              <PosterGridSkeleton
                cardWidth={cardWidth}
                gap={GRID_GAP}
                rowGap={GRID_ROW_GAP}
                count={columns * 2}
              />
            ) : loadError && !all.length ? (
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
                icon={
                  segment === 'favorites'
                    ? 'heart-outline'
                    : segment === 'watched'
                      ? 'checkmark-circle-outline'
                      : 'bookmark-outline'
                }
                title={
                  otherKindOnShelf
                    ? `No ${kind === 'tv' ? 'series' : 'films'} in this shelf`
                    : segment === 'favorites'
                      ? 'No favourites yet'
                      : segment === 'watched'
                        ? 'Nothing watched yet'
                        : 'Your watchlist is empty'
                }
                body={
                  otherKindOnShelf
                    ? 'Switch to All to see everything on this shelf.'
                    : segment === 'favorites'
                      ? 'Tap the heart on a film or series to keep it close.'
                      : segment === 'watched'
                        ? 'Mark a film or series as watched and it will live here.'
                        : 'Save a film or series to come back to it later.'
                }
                actionLabel={otherKindOnShelf ? 'Show all titles' : 'Discover titles'}
                onAction={otherKindOnShelf ? () => setKind('all') : () => router.push('/discover')}
              />
            )}
          </View>
        }
        renderItem={({ item }) => (
          <LibraryCard entry={item} width={cardWidth} />
        )}
      />
    </View>
  );
}

function Stat({
  value,
  label,
  accent,
  active,
  onPress,
}: {
  value: string | number;
  label: string;
  accent?: boolean;
  active?: boolean;
  onPress?: () => void;
}) {
  return (
    <PressScale
      onPress={onPress}
      disabled={!onPress}
      haptic={onPress ? 'selection' : 'none'}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={onPress ? { selected: active } : undefined}
      containerStyle={styles.statWrap}
      style={[styles.stat, active && styles.statActive]}>
      <Text
        style={[
          styles.statValue,
          accent && styles.statValueAccent,
          active && styles.statValueActive,
        ]}>
        {value}
      </Text>
      <Text style={[styles.statLabel, active && styles.statLabelActive]}>{label}</Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingHorizontal: 20 },
  gridRow: {
    columnGap: GRID_GAP,
    alignItems: 'flex-start',
  },
  gridRowGap: {
    height: GRID_ROW_GAP,
  },
  header: { gap: 14, paddingBottom: GRID_ROW_GAP },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleBlock: { flex: 1, gap: 3 },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  profileButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 42,
    lineHeight: 45,
    letterSpacing: -0.2,
  },
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: 12,
  },
  statWrap: { flex: 1 },
  stat: { alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 48 },
  statActive: { backgroundColor: colors.goldWash },
  statValue: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 25,
    lineHeight: 28,
    fontVariant: ['tabular-nums'],
  },
  statValueAccent: { color: colors.gold },
  statValueActive: { color: colors.gold },
  statLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10,
  },
  statLabelActive: { color: colors.textSecondary },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 22,
    backgroundColor: colors.border,
  },
  count: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
  },
});
