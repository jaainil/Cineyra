import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { AuthWall } from '@/components/ui/auth-wall';
import { EmptyState } from '@/components/ui/empty-state';
import { LibraryCard } from '@/components/ui/library-card';
import { PosterGridSkeleton } from '@/components/ui/skeleton';
import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { useAuth } from '@/lib/auth-context';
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

export default function LibraryScreen() {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState<number>();
  const width = containerWidth ?? windowWidth;
  const { entries, refresh, isLoading, loadError } = useLibrary();
  const { segment: segmentParam } = useLocalSearchParams<{ segment?: string }>();
  const requestedSegment = Array.isArray(segmentParam) ? segmentParam[0] : segmentParam;
  const segment: Segment = SEGMENTS.some((item) => item.key === requestedSegment)
    ? (requestedSegment as Segment)
    : 'watchlist';
  const listRef = useRef<React.ComponentRef<typeof FlatList<LibraryEntry>>>(null);
  useTabScrollToTop('library', listRef);
  const [refreshing, setRefreshing] = useState(false);
  const [kind, setKind] = useState<KindFilter>('all');

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  const all = useMemo(() => Object.values(entries), [entries]);
  const scoped = useMemo(
    () => (kind === 'all' ? all : all.filter((entry) => entry.mediaType === kind)),
    [all, kind]
  );

  const watched = scoped.filter((entry) => entry.status === 'watched');
  const watchlist = scoped.filter((entry) => entry.status === 'watchlist');
  const favorites = scoped.filter((entry) => entry.favorite);

  const rated = watched.filter((entry) => entry.rating !== null);
  const average =
    rated.length > 0
      ? rated.reduce((sum, entry) => sum + (entry.rating ?? 0), 0) / rated.length
      : 0;

  const list =
    segment === 'watchlist' ? watchlist : segment === 'watched' ? watched : favorites;

  const columns = width > 1000 ? 5 : width > 700 ? 4 : 3;
  const gap = 12;
  const horizontalPadding = 20;
  const cardWidth = (Math.min(width, 1100) - horizontalPadding * 2 - gap * (columns - 1)) / columns;

  async function onRefresh() {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }

  if (!user) {
    return (
      <AuthWall
        eyebrow="YOUR PERSONAL COLLECTION"
        title="A home for every film you keep."
        subtitle="Track what you want to see, remember what you loved, and rate it your way."
        bullets={[
          'Build a watchlist that actually gets watched',
          'Rate films out of 10 and keep a viewing diary',
          'Share reviews with a community of film lovers',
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
        columnWrapperStyle={columns > 1 ? { gap } : undefined}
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
                <Text style={styles.eyebrow}>YOUR PERSONAL COLLECTION</Text>
                <Text style={styles.title}>Library</Text>
              </View>
              <Pressable
                onPress={() => router.push('/profile')}
                style={({ pressed }) => [pressed && styles.pressed]}>
                <Avatar name={user.name || user.email} seed={user.id} size={36} />
              </Pressable>
            </View>
            <View style={styles.segments}>
              {KINDS.map((item) => {
                const active = kind === item.key;
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => setKind(item.key)}
                    style={[styles.segment, active && styles.segmentActive]}>
                    <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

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

            <View style={styles.segments}>
              {SEGMENTS.map((item) => {
                const active = segment === item.key;
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => router.setParams({ segment: item.key })}
                    style={[styles.segment, active && styles.segmentActive]}>
                    <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {list.length > 0 ? (
              <Text style={styles.count}>
                {list.length} {list.length === 1 ? 'title' : 'titles'}
                {isLoading ? ' · syncing' : ''}
              </Text>
            ) : isLoading && !all.length ? (
              <PosterGridSkeleton cardWidth={cardWidth} gap={gap} count={columns * 2} />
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
                  segment === 'favorites'
                    ? 'No favourites yet'
                    : segment === 'watched'
                      ? 'Nothing watched yet'
                      : 'Your watchlist is empty'
                }
                body={
                  segment === 'favorites'
                    ? 'Tap the heart on a film or series to keep it close.'
                    : segment === 'watched'
                      ? 'Mark a film or series as watched and it will live here.'
                      : 'Find something that looks like your kind of night.'
                }
                actionLabel="Discover titles"
                onAction={() => router.push('/discover')}
              />
            )}
          </View>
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
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={onPress ? { selected: active } : undefined}
      style={({ pressed }) => [styles.stat, pressed && onPress && styles.pressed]}>
      <Text
        style={[
          styles.statValue,
          accent && styles.statValueAccent,
          active && styles.statValueActive,
        ]}>
        {value}
      </Text>
      <Text style={[styles.statLabel, active && styles.statLabelActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingHorizontal: 20 },
  header: { gap: 16, paddingBottom: 18 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9,
    letterSpacing: 2,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 42,
    lineHeight: 44,
  },
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: 14,
  },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 26,
  },
  statValueAccent: { color: colors.gold },
  statValueActive: { color: colors.gold },
  statLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 9.5,
  },
  statLabelActive: { color: colors.textSecondary },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
    backgroundColor: colors.border,
  },
  segments: {
    flexDirection: 'row',
    backgroundColor: colors.panelInset,
    borderRadius: radius.pill,
    padding: 3,
  },
  segment: {
    flex: 1,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  segmentLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  segmentLabelActive: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
  count: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  pressed: { opacity: 0.75 },
});
