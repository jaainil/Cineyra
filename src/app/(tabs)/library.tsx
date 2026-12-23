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
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { LibraryCard } from '@/components/ui/library-card';
import { PressScale } from '@/components/ui/press-scale';
import { SegmentedTabs } from '@/components/ui/segmented-tabs';
import { PosterGridSkeleton, Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, spacing } from '@/constants/tokens';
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
  const { user, isLoading: authLoading } = useAuth();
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
  const { list, otherKindOnShelf } = useMemo(() => {
    const list: LibraryEntry[] = [];
    let hasOtherKind = false;
    for (const entry of all) {
      if (!(segment === 'favorites' ? entry.favorite : entry.status === segment)) continue;
      if (kind === 'all' || entry.mediaType === kind) list.push(entry);
      else hasOtherKind = true;
    }
    return { list, otherKindOnShelf: !list.length && hasOtherKind };
  }, [all, kind, segment]);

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

  if (!authLoading && !user) {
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
              <Text accessibilityRole="header" style={styles.title}>Library</Text>
              {user ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Open your profile"
                  haptic="selection"
                  style={styles.profileButton}
                  onPress={() => router.push('/profile')}>
                  <Avatar name={user.name || user.email} seed={user.id} size={34} />
                </PressScale>
              ) : (
                <View style={styles.profileButton}><Skeleton width={34} height={34} radius={17} /></View>
              )}
            </View>
            <SegmentedTabs
              tabs={SEGMENTS}
              active={segment}
              onChange={(next) => router.setParams({ segment: next })}
            />
            <View style={styles.kindRow}>
              {KINDS.map((item) => (
                <Chip
                  key={item.key}
                  label={item.label}
                  active={kind === item.key}
                  haptic={kind !== item.key}
                  onPress={() => setKind(item.key)}
                />
              ))}
              {list.length > 0 ? (
                <Text style={styles.count}>
                  {list.length} {list.length === 1 ? 'title' : 'titles'}
                  {isLoading ? ' · syncing' : ''}
                </Text>
              ) : null}
            </View>

            {list.length > 0 ? null : (authLoading || isLoading) && !all.length ? (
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
  profileButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 42,
    lineHeight: 45,
    letterSpacing: -0.2,
  },
  count: {
    marginLeft: 'auto',
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 13,
  },
  kindRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
});
