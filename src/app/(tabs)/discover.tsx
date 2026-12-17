import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, { css } from 'react-native-reanimated';

import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { PosterCard } from '@/components/ui/poster-card';
import { PressScale } from '@/components/ui/press-scale';
import { PosterGridSkeleton } from '@/components/ui/skeleton';
import { CSS_EASE_OUT } from '@/constants/motion';
import { colors, fonts, posterUrl, radius, spacing } from '@/constants/tokens';
import { useApi, useDebouncedValue } from '@/hooks/use-api';
import { api } from '@/lib/api';
import { useAccountData } from '@/lib/account-data';
import { useAuth } from '@/lib/auth-context';
import { useLibrary } from '@/lib/library-context';
import { offlineHome, offlineMovies, offlineSearch } from '@/lib/offline';
import { useTabVisited } from '@/hooks/use-tab-visited';
import { logRecommendationImpressions } from '@/lib/recommendations';
import { useTabScrollToTop } from '@/lib/tab-scroll';
import type {
  CatalogSearch, CollectionPreview, MovieSummary, RecommendationMovie, SearchItem, SearchResults,
} from '@/types/movie';
import type { Show } from '@/types/tv';

type BrowseSort = 'popular' | 'top_rated' | 'newest';
type Sort = BrowseSort | 'for_you';
type DiscoverItem = SearchItem | RecommendationMovie;

const SORTS: { key: Sort; label: string }[] = [
  { key: 'for_you', label: 'For you' },
  { key: 'popular', label: 'Popular' },
  { key: 'top_rated', label: 'Top rated' },
  { key: 'newest', label: 'Newest' },
];

/** Poster grid rhythm: tighter across columns, roomier between rows under the meta. */
const GRID_GAP = 12;
const GRID_ROW_GAP = 16;

function GridRowSeparator() {
  return <View style={styles.gridRowGap} />;
}

const searchMotion = css.create({
  bar: {
    transitionProperty: ['backgroundColor', 'borderColor'],
    transitionDuration: 150,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

/** PosterCard only needs display fields; routing uses the original item. */
function displayMovie(item: SearchItem): MovieSummary {
  return { ...item, mediaType: 'movie', backdropPath: null };
}

export default function DiscoverScreen() {
  return useTabVisited() ? <DiscoverContent /> : null;
}

function DiscoverContent() {
  const isFocused = useIsFocused();
  const { width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState<number>();
  const width = containerWidth ?? windowWidth;
  const { user } = useAuth();
  const { getEntryFor } = useLibrary();
  const { recommendations } = useAccountData();

  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [genre, setGenre] = useState<number | undefined>();
  const [sort, setSort] = useState<Sort>(user ? 'for_you' : 'popular');
  const sortTouched = useRef(false);

  const debounced = useDebouncedValue(query.trim(), 350);
  const isSearching = debounced.length > 0;
  const hasPersonalized = !!recommendations?.personalized;
  const showForYou = sort === 'for_you' && hasPersonalized && !isSearching;
  const effectiveSort: Sort = sort === 'for_you' && !hasPersonalized ? 'popular' : sort;
  const browseSort: BrowseSort = effectiveSort === 'for_you' ? 'popular' : effectiveSort;

  /* eslint-disable react-hooks/set-state-in-effect -- sort resets when auth state changes */
  useEffect(() => {
    if (!user) {
      // Always reset: a touched 'for_you' sort would leave no chip selected
      // for guests (the chip is hidden) while silently falling back.
      setSort('popular');
      return;
    }
    if (!sortTouched.current && hasPersonalized) setSort('for_you');
    if (!sortTouched.current && recommendations && !hasPersonalized) setSort('popular');
  }, [user, hasPersonalized, recommendations]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const personalizedItems = useMemo<RecommendationMovie[]>(() => {
    if (!recommendations?.personalized) return [];
    const seen = new Set<number>();
    const feed: (RecommendationMovie | null | undefined)[] = [
      recommendations.hero,
      ...recommendations.rails.flatMap((rail) => rail.movies),
      ...(recommendations.reserve ?? []),
    ];
    const items: RecommendationMovie[] = [];
    for (const movie of feed) {
      if (!movie || seen.has(movie.id)) continue;
      seen.add(movie.id);
      items.push({ ...movie, mediaType: 'movie' });
    }
    return items;
  }, [recommendations]);

  const personalizedResults = useMemo(
    () => genre
      ? personalizedItems.filter((item) => item.genreIds.includes(genre))
      : personalizedItems,
    [personalizedItems, genre]
  );

  const loggedDiscover = useRef<string | null>(null);
  useEffect(() => {
    if (!isFocused || !showForYou || !recommendations?.requestId || !personalizedResults.length) return;
    const impressionKey = `${recommendations.requestId}:${genre ?? 'all'}`;
    if (loggedDiscover.current === impressionKey) return;
    loggedDiscover.current = impressionKey;
    // Log what this surface actually showed, not the whole cached feed.
    const visible = {
      ...recommendations,
      hero: personalizedResults[0] ?? null,
      rails: personalizedResults.length > 1
        ? [{
            key: 'for-you',
            title: 'For you',
            eyebrow: 'Your Taste DNA',
            movies: personalizedResults.slice(1),
          }]
        : [],
      reserve: [],
    };
    void logRecommendationImpressions(visible, 'discover').catch(() => undefined);
  }, [isFocused, showForYou, recommendations, personalizedResults, genre]);

  // A genre or sort applies to films; the default browse mixes in trending series.
  const includeSeries = !showForYou && !genre && browseSort === 'popular';
  const movies = useApi<SearchResults>(
    !isSearching && !showForYou
      ? `/api/movies/discover?${genre ? `genre=${genre}&` : ''}sort=${browseSort}`
      : null
  );
  const shows = useApi<{ shows: Show[] }>(
    !isSearching && includeSeries ? '/api/tv/catalog' : null
  );
  const search = useApi<CatalogSearch>(
    isSearching ? `/api/search?query=${encodeURIComponent(debounced)}` : null
  );
  const collectionsQuery = useApi<{ collections: CollectionPreview[] }>('/api/collections');
  const listRef = useRef<React.ComponentRef<typeof FlatList<DiscoverItem>>>(null);
  useTabScrollToTop('discover', listRef);
  const [more, setMore] = useState<{
    key: string;
    items: MovieSummary[];
    page: number;
  }>({ key: '', items: [], page: 1 });
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<{ key: string; message: string } | null>(null);

  // Refresh regional results when the tab comes back into focus (for example
  // after the country was changed in onboarding).
  const firstFocus = useRef(true);
  const refreshMovies = movies.refresh;
  const refreshShows = shows.refresh;
  const refreshCollections = collectionsQuery.refresh;
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      refreshMovies();
      refreshShows();
      refreshCollections();
    }, [refreshMovies, refreshShows, refreshCollections])
  );

  const data = movies.data;
  const error = isSearching
    ? search.error
    : showForYou
      ? null
      : movies.error ?? (includeSeries ? shows.error : null);
  const isLoading = isSearching
    ? search.isLoading
    : showForYou
      ? false
      : (movies.isLoading && !movies.data) || (includeSeries && shows.isLoading && !shows.data);
  const filterKey = `${debounced}|${genre ?? 'all'}|${effectiveSort}`;

  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [filterKey]);

  const results = useMemo<DiscoverItem[]>(() => {
    if (isSearching) {
      if (search.data) return search.data.results;
      if (!search.error) return [];
      return offlineSearch(debounced).map((movie) => ({ ...movie, mediaType: 'movie' as const }));
    }
    if (showForYou) return personalizedResults;
    const primary = movies.data?.results ?? (movies.error
      ? genre
        ? offlineMovies.filter((movie) => movie.genreIds.includes(genre))
        : [...offlineHome.popular]
      : []);
    const extra = more.key === filterKey ? more.items : [];
    const seen = new Set<string>();
    const filmItems = [...primary, ...extra].flatMap((movie) => {
      const item: SearchItem = { ...movie, mediaType: 'movie' };
      const key = `${item.mediaType}:${item.id}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [item];
    });
    if (!includeSeries) return filmItems;
    const showItems: SearchItem[] = (shows.data?.shows ?? []).flatMap((show) => {
      const key = `tv:${show.id}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{
        id: show.id,
        mediaType: 'tv' as const,
        title: show.title,
        overview: '',
        posterPath: show.posterPath,
        releaseDate: show.releaseDate,
        voteAverage: 0,
        voteCount: 0,
        genreIds: [],
        originalLanguage: 'en',
        popularity: 0,
      }];
    });
    // Two films for every series keeps discovery film-led without hiding TV.
    const mixed: SearchItem[] = [];
    let film = 0;
    let series = 0;
    while (film < filmItems.length || series < showItems.length) {
      for (let index = 0; index < 2 && film < filmItems.length; index += 1) {
        mixed.push(filmItems[film]);
        film += 1;
      }
      if (series < showItems.length) {
        mixed.push(showItems[series]);
        series += 1;
      }
    }
    return mixed;
  }, [debounced, genre, isSearching, showForYou, personalizedResults,
    includeSeries, more, movies.data, movies.error, search.data, search.error, shows.data, filterKey]);

  const columns = width > 1000 ? 5 : width > 700 ? 4 : width < 360 ? 2 : 3;
  const horizontalPadding = 20;
  const available =
    Math.min(width, 1100) - horizontalPadding * 2 - GRID_GAP * (columns - 1);
  const cardWidth = Math.max(96, available / columns);

  const lastLoadedPage = more.key === filterKey ? more.page : (data?.page ?? 1);
  const canLoadMore = !isSearching && !showForYou && !!data && lastLoadedPage < data.totalPages;

  async function loadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const nextPage = (more.key === filterKey ? more.page : 1) + 1;
      const payload = await api<SearchResults>(
        `/api/movies/discover?${genre ? `genre=${genre}&` : ''}sort=${browseSort}&page=${nextPage}`
      );
      setMore({
        key: filterKey,
        items: [
          ...(more.key === filterKey ? more.items : []),
          ...(Array.isArray(payload?.results) ? payload.results : []),
        ],
        page: Number.isInteger(payload?.page) ? payload.page : nextPage,
      });
    } catch (error) {
      setMoreError({
        key: filterKey,
        message: error instanceof Error ? error.message : 'Could not load more films.',
      });
    } finally {
      setLoadingMore(false);
    }
  }

  const activeMoreError = moreError?.key === filterKey ? moreError.message : null;

  return (
    <View
      style={styles.root}
      onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width)}>
      <FlatList
        ref={listRef}
        key={`grid-${columns}`}
        data={results}
        numColumns={columns}
        keyExtractor={(item) => `${item.mediaType}:${item.id}`}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: 10,
            paddingBottom: spacing.xxl,
          },
        ]}
        contentInsetAdjustmentBehavior="always"
        columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
        ItemSeparatorComponent={columns > 1 ? GridRowSeparator : undefined}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.headerWrap}>
            <View style={styles.titleRow}>
              <Text accessibilityRole="header" style={styles.title}>Discover</Text>
              <View style={styles.headerActions}>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Release calendar"
                  haptic="selection"
                  hitSlop={4}
                  onPress={() => router.push('/calendar')}
                  style={styles.iconButton}>
                  <Ionicons name="calendar-outline" size={17} color={colors.text} />
                </PressScale>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Shuffle a title"
                  accessibilityState={{ disabled: !results.length }}
                  haptic="selection"
                  hitSlop={4}
                  disabled={!results.length}
                  onPress={() => {
                    if (!results.length) return;
                    const pick = results[Math.floor(Math.random() * results.length)];
                    router.push(`/${pick.mediaType}/${pick.id}`);
                  }}
                  style={[styles.iconButton, !results.length && styles.iconButtonDisabled]}>
                  <Ionicons name="shuffle" size={17} color={colors.gold} />
                </PressScale>
              </View>
            </View>

            <Animated.View style={[styles.searchBar, searchMotion.bar, focused && styles.searchBarFocused]}>
              <Ionicons
                name="search"
                size={17}
                color={focused ? colors.gold : colors.textFaint}
              />
              <TextInput
                accessibilityLabel="Search films and series"
                value={query}
                onChangeText={setQuery}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                placeholder="Search films and series"
                placeholderTextColor={colors.textFaint}
                selectionColor={colors.gold}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                style={styles.searchInput}
              />
              {query.length > 0 ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  haptic="selection"
                  hitSlop={4}
                  onPress={() => setQuery('')}
                  style={styles.clearSearch}>
                  <Ionicons name="close-circle" size={17} color={colors.textFaint} />
                </PressScale>
              ) : null}
            </Animated.View>

            {!isSearching ? (
              <>
                <View style={styles.discoveryActions}>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel="Scan ticket"
                    haptic="selection"
                    hitSlop={4}
                    onPress={() => router.push('/scan-ticket')}
                    style={styles.discoveryAction}>
                    <Ionicons name="scan-outline" size={18} color={colors.gold} />
                    <Text style={styles.discoveryActionLabel}>Scan ticket</Text>
                  </PressScale>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel="Import reel"
                    haptic="selection"
                    hitSlop={4}
                    onPress={() => router.push('/import-reel')}
                    style={styles.discoveryAction}>
                    <Ionicons name="logo-instagram" size={17} color={colors.gold} />
                    <Text style={styles.discoveryActionLabel}>Import reel</Text>
                  </PressScale>
                </View>

                {user ? (
                  !recommendations ? (
                    <View style={styles.forYouCard}>
                      <View style={styles.forYouIcon}>
                        <ActivityIndicator size="small" color={colors.gold} />
                      </View>
                      <View style={styles.forYouText}>
                        <Text style={styles.forYouEyebrow}>Reading your taste profile</Text>
                        <Text style={styles.forYouTitle}>Finding recommendations from your ratings…</Text>
                      </View>
                    </View>
                  ) : hasPersonalized ? (
                    <View style={styles.forYouCard}>
                      <View style={styles.forYouIcon}>
                        <Ionicons name="sparkles" size={17} color={colors.gold} />
                      </View>
                      <View style={styles.forYouText}>
                        <Text style={styles.forYouEyebrow}>From your taste profile</Text>
                        <Text style={styles.forYouTitle} numberOfLines={2}>
                          {recommendations.tasteDna?.genres.length
                            ? `Because you love ${recommendations.tasteDna.genres.slice(0, 3).map((bar) => bar.label).join(' · ')}`
                            : 'Ranked by your Taste DNA'}
                        </Text>
                      </View>
                      <PressScale
                        accessibilityRole="button"
                        accessibilityLabel="Open Mood Match"
                        haptic="selection"
                        hitSlop={6}
                        onPress={() => router.push('/for-you')}
                        style={styles.forYouAction}>
                        <Text style={styles.forYouActionText}>Mood Match</Text>
                        <Ionicons name="arrow-forward" size={13} color={colors.gold} />
                      </PressScale>
                    </View>
                  ) : (
                    <PressScale
                      accessibilityRole="button"
                      accessibilityLabel="Set up recommendations by rating films in your library"
                      haptic="selection"
                      onPress={() => router.push('/onboarding')}
                      style={styles.forYouCard}>
                      <View style={styles.forYouIcon}>
                        <Ionicons name="options-outline" size={17} color={colors.gold} />
                      </View>
                      <View style={styles.forYouText}>
                        <Text style={styles.forYouEyebrow}>Recommendations</Text>
                        <Text style={styles.forYouTitle}>
                          Rate films in your library to get recommendations here.
                        </Text>
                      </View>
                      <Ionicons name="arrow-forward" size={15} color={colors.gold} />
                    </PressScale>
                  )
                ) : null}

                <View style={styles.sortRow}>
                  {SORTS.filter((item) => item.key !== 'for_you' || user).map((item) => (
                    <Chip
                      key={item.key}
                      label={item.label}
                      active={effectiveSort === item.key}
                      haptic
                      onPress={() => {
                        sortTouched.current = true;
                        setGenre(undefined);
                        setSort(item.key);
                      }}
                    />
                  ))}
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.genreRow}>
                  <Chip label="All genres" active={!genre} haptic onPress={() => setGenre(undefined)} />
                  {offlineHome.genres.map((item) => (
                    <Chip
                      key={item.id}
                      label={item.name}
                      active={genre === item.id}
                      haptic
                      onPress={() => setGenre(genre === item.id ? undefined : item.id)}
                    />
                  ))}
                </ScrollView>

                {showForYou ? (
                  <View style={styles.searchMeta}>
                    <Text style={styles.searchMetaText}>
                      {isLoading
                        ? 'Reading your Taste DNA…'
                        : `${results.length} film${results.length === 1 ? '' : 's'} ranked for you${genre ? ' in this genre' : ''}`}
                    </Text>
                  </View>
                ) : null}

                {collectionsQuery.data?.collections.length ? (
                  <View style={styles.collectionsWrap}>
                    <View style={styles.collectionsHeader}>
                      <Text style={styles.collectionsTitle}>Collections</Text>
                        <PressScale
                          accessibilityRole="button"
                          accessibilityLabel="See all collections"
                          haptic="selection"
                          hitSlop={4}
                          onPress={() => router.push('/collections')}
                          style={styles.collectionsLink}>
                          <Text style={styles.collectionsAction}>See all</Text>
                          <Ionicons name="chevron-forward" size={12} color={colors.gold} />
                        </PressScale>
                    </View>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.collectionRow}>
                      {collectionsQuery.data.collections.slice(0, 5).map((collection) => (
                        <PressScale
                          key={collection.id}
                          accessibilityRole="button"
                          accessibilityLabel={`${collection.title}${collection.count ? `, ${collection.count} films` : ''}`}
                          haptic="selection"
                          onPress={() => router.push(`/collection/${collection.id}`)}
                          style={styles.collectionCard}>
                          {collection.preview[0]?.posterPath ? (
                            <Image
                              source={{
                                uri:
                                  posterUrl(
                                    collection.preview[0].posterPath,
                                    'w342'
                                  ) ?? '',
                              }}
                              style={StyleSheet.absoluteFill}
                              contentFit="cover"
                              transition={200}
                              recyclingKey={`collection:${collection.id}`}
                            />
                          ) : null}
                          <LinearGradient
                            colors={[`${collection.colors[0]}CC`, 'rgba(8,8,11,0.92)']}
                            style={StyleSheet.absoluteFill}
                          />
                          <Text style={styles.collectionEyebrow}>
                            {collection.count ? `${collection.count} films` : 'Curated'}
                          </Text>
                          <Text style={styles.collectionTitle} numberOfLines={2}>
                            {collection.title}
                          </Text>
                        </PressScale>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}
              </>
            ) : (
              <View style={styles.searchMeta}>
                <Text style={styles.searchMetaText}>
                  {isLoading
                    ? 'Searching…'
                    : search.data?.fuzzy
                      ? `Closest matches for`
                      : `${results.length} results for`}{' '}
                  <Text style={styles.searchMetaQuery}>“{debounced}”</Text>
                </Text>
              </View>
            )}

            {error ? (
              <View style={styles.offlineBanner}>
                <Ionicons name="cloud-offline-outline" size={14} color={colors.gold} />
                <Text style={styles.offlineText}>Showing offline picks — reconnect for more.</Text>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <PosterCard
            movie={displayMovie(item)}
            mediaType={item.mediaType}
            width={cardWidth}
            typeLabel={item.mediaType === 'tv' ? 'Series' : undefined}
            reason={showForYou && 'reason' in item ? item.reason : undefined}
            entry={getEntryFor(item.mediaType, item.id)}
            onPress={() => router.push(`/${item.mediaType}/${item.id}`)}
          />
        )}
        ListEmptyComponent={
          isLoading ? (
            <PosterGridSkeleton
              cardWidth={cardWidth}
              gap={GRID_GAP}
              rowGap={GRID_ROW_GAP}
              count={columns * 2}
            />
          ) : (
            <EmptyState
              icon="film-outline"
              title={showForYou ? 'Nothing in this corner yet' : 'Nothing found'}
              body={
                isSearching
                  ? 'Try a shorter title or check the spelling.'
                  : showForYou && genre
                    ? 'Your taste profile has no strong match in this genre yet. Try another or explore all films.'
                    : 'Nothing matches this filter right now.'
              }
              actionLabel={
                isSearching ? 'Clear search' : showForYou && genre ? 'Clear genre' : undefined
              }
              onAction={() => {
                if (isSearching) setQuery('');
                else if (showForYou) setGenre(undefined);
              }}
            />
          )
        }
        ListFooterComponent={
          activeMoreError ? (
            <View style={styles.moreErrorWrap}>
              <Text accessibilityLiveRegion="polite" style={styles.moreErrorText}>{activeMoreError}</Text>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Try loading more films again"
                haptic="selection"
                hitSlop={4}
                onPress={() => void loadMore()}
                disabled={loadingMore}
                containerStyle={styles.loadMoreWrap}
                style={styles.loadMore}>
                <Text style={styles.loadMoreText}>Try again</Text>
              </PressScale>
            </View>
          ) : canLoadMore ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Load more films"
              haptic="selection"
              hitSlop={4}
              onPress={() => void loadMore()}
              disabled={loadingMore}
              containerStyle={styles.loadMoreWrap}
              style={styles.loadMore}>
              {loadingMore ? (
                <ActivityIndicator size="small" color={colors.gold} />
              ) : (
                <>
                  <Ionicons name="chevron-down" size={14} color={colors.text} />
                  <Text style={styles.loadMoreText}>Load more films</Text>
                </>
              )}
            </PressScale>
          ) : (
            <View style={styles.footerSpace} />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: {
    paddingHorizontal: 20,
  },
  gridRow: {
    columnGap: GRID_GAP,
    alignItems: 'flex-start',
  },
  gridRowGap: {
    height: GRID_ROW_GAP,
  },
  headerWrap: {
    gap: 12,
    paddingBottom: GRID_ROW_GAP,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  title: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 31,
    letterSpacing: -0.2,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  iconButtonDisabled: { opacity: 0.45 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 12,
  },
  searchBarFocused: {
    borderColor: colors.goldBorderStrong,
    backgroundColor: colors.goldWash,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 14,
    paddingVertical: spacing.sm,
  },
  clearSearch: {
    width: 38,
    minHeight: 38,
    marginRight: -12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discoveryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  discoveryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  discoveryActionLabel: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  forYouCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: 'rgba(233,182,76,0.26)',
  },
  forYouIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.09)',
  },
  forYouText: { flex: 1, gap: 2 },
  forYouEyebrow: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10.5,
  },
  forYouTitle: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
  },
  forYouAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 34,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(233,182,76,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.3)',
  },
  forYouActionText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
  },
  sortRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  genreRow: {
    gap: 8,
    paddingRight: 20,
  },
  collectionsWrap: {
    gap: 10,
    marginTop: 4,
  },
  collectionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  collectionsTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11,
    letterSpacing: 0.3,
  },
  collectionsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    minHeight: 36,
    paddingVertical: 6,
  },
  collectionsAction: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
  },
  collectionRow: {
    gap: 10,
    paddingRight: 20,
  },
  collectionCard: {
    width: 176,
    height: 94,
    borderRadius: radius.lg,
    overflow: 'hidden',
    padding: 10,
    justifyContent: 'flex-end',
    gap: 2,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  collectionEyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 9.5,
    letterSpacing: 0.8,
  },
  collectionTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 19,
  },
  searchMeta: {
    paddingTop: 2,
  },
  searchMetaText: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  searchMetaQuery: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(233,182,76,0.07)',
  },
  offlineText: {
    color: colors.gold,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  moreErrorWrap: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  moreErrorText: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 12.5,
    textAlign: 'center',
  },
  loadMoreWrap: {
    alignSelf: 'center',
    maxWidth: 280,
    marginTop: 18,
    marginBottom: 8,
  },
  loadMore: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    justifyContent: 'center',
  },
  loadMoreText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  footerSpace: {
    height: 20,
  },
});
