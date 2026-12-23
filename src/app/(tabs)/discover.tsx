import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  type TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/components/ui/chip';
import { DiscoveryHeading, DiscoveryInput, discoveryStyles } from '@/components/ui/discovery-screen';
import { EmptyState } from '@/components/ui/empty-state';
import { PosterCard } from '@/components/ui/poster-card';
import { PressScale } from '@/components/ui/press-scale';
import { PosterGridSkeleton } from '@/components/ui/skeleton';
import { colors, fonts, posterUrl, radius, spacing, touchTarget } from '@/constants/tokens';
import { useApi, useDebouncedValue } from '@/hooks/use-api';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { api } from '@/lib/api';
import { appendMorePage, createLoadMoreGate, discoverFilterKey } from '@/lib/discover-race';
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

/** PosterCard only needs display fields; routing uses the original item. */
function displayMovie(item: SearchItem): MovieSummary {
  return { ...item, mediaType: 'movie', backdropPath: null };
}

export default function DiscoverScreen() {
  return useTabVisited() ? <DiscoverContent /> : null;
}

function DiscoverContent() {
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const { width: windowWidth } = useLayoutDimensions();
  const [containerWidth, setContainerWidth] = useState<number>();
  const width = containerWidth ?? windowWidth;
  const { user } = useAuth();
  const { getEntryFor } = useLibrary();
  const { recommendations } = useAccountData();

  const [query, setQuery] = useState('');
  const searchInput = useRef<ComponentRef<typeof TextInput>>(null);
  const [genre, setGenre] = useState<number | undefined>();
  const [sort, setSort] = useState<Sort>(user ? 'for_you' : 'popular');
  const sortTouched = useRef(false);

  const searchTerm = query.trim();
  const debounced = useDebouncedValue(searchTerm, 350);
  const isSearching = debounced.length > 0;
  const searchActive = searchTerm.length > 0;
  const searchPending = searchTerm !== debounced;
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
    if (!isFocused || searchPending || !showForYou || !recommendations?.requestId || !personalizedResults.length) return;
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
            movies: personalizedResults.slice(1),
          }]
        : [],
      reserve: [],
    };
    void logRecommendationImpressions(visible, 'discover').catch(() => undefined);
  }, [isFocused, searchPending, showForYou, recommendations, personalizedResults, genre]);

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
    items: SearchItem[];
    page: number;
    totalPages?: number;
  }>({ key: '', items: [], page: 1 });
  const [loadingRequest, setLoadingRequest] = useState<{ key: string; id: number } | null>(null);
  const moreGate = useRef(createLoadMoreGate());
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
  const filterKey = discoverFilterKey({
    userId: user?.id,
    isSearching,
    debounced,
    genre,
    effectiveSort,
  });

  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [filterKey]);

  const results = useMemo<DiscoverItem[]>(() => {
    if (isSearching) {
      if (search.data) {
        const seen = new Set<string>();
        return [...search.data.results, ...(more.key === filterKey ? more.items : [])].filter((item) => {
          const key = `${item.mediaType}:${item.id}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      }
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
  const horizontalPadding = width < 360 ? 16 : 20;
  const available =
    Math.min(width, 1100) - horizontalPadding * 2 - GRID_GAP * (columns - 1);
  const cardWidth = available / columns;

  const pageData = isSearching ? search.data : data;
  const lastLoadedPage = more.key === filterKey ? more.page : (pageData?.page ?? 1);
  const totalPages = (more.key === filterKey ? more.totalPages : undefined) ?? pageData?.totalPages ?? 1;
  const canLoadMore = !showForYou && !!pageData && lastLoadedPage < totalPages;
  // The gate blocks duplicate requests per filter; the state only drives the
  // footer spinner. A request from another filter is hidden immediately.
  const loadingMore = loadingRequest?.key === filterKey;

  async function loadMore() {
    if (!canLoadMore) return;
    const key = filterKey;
    const requestId = moreGate.current.start(key);
    if (requestId === null) return;
    setLoadingRequest({ key, id: requestId });
    setMoreError(null);
    try {
      const nextPage = lastLoadedPage + 1;
      const payload = isSearching
        ? await api<CatalogSearch>(`/api/search?query=${encodeURIComponent(debounced)}&page=${nextPage}`)
        : await api<SearchResults>(`/api/movies/discover?${genre ? `genre=${genre}&` : ''}sort=${browseSort}&page=${nextPage}`);
      // A response that lands after the filter changed belongs to the old view.
      if (!moreGate.current.isCurrent(key, requestId)) return;
      setMore((current) => appendMorePage(current, key, nextPage, payload));
    } catch (error) {
      if (!moreGate.current.isCurrent(key, requestId)) return;
      setMoreError({
        key,
        message: error instanceof Error ? error.message : 'Could not load more titles.',
      });
    } finally {
      moreGate.current.finish(key, requestId);
      setLoadingRequest((current) =>
        current?.key === key && current.id === requestId ? null : current
      );
    }
  }

  const activeMoreError = moreError?.key === filterKey ? moreError.message : null;
  const activeGenre = genre ? offlineHome.genres.find((item) => item.id === genre)?.name : null;
  const isGridLoading = isLoading || searchPending;
  const canShuffle = !searchPending && results.length > 0;
  const isUsingOfflinePicks = isSearching ? !!search.error && !search.data : !!movies.error && !movies.data;

  function clearSearch() {
    setQuery('');
    searchInput.current?.focus();
  }

  function retryResults() {
    if (isSearching) search.refresh();
    else {
      refreshMovies();
      if (includeSeries) refreshShows();
    }
  }

  return (
    <View
      style={styles.root}
      onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width)}>
      <FlatList
        ref={listRef}
        key={`grid-${columns}`}
        style={styles.list}
        data={searchPending ? undefined : results}
        numColumns={columns}
        keyExtractor={(item) => `${item.mediaType}:${item.id}`}
        contentContainerStyle={{
          paddingHorizontal: horizontalPadding,
          paddingTop: (Platform.OS === 'web' ? insets.top : 0) + spacing.lg,
          paddingBottom: Platform.OS === 'web' ? 140 : spacing.xxl,
        }}
        contentInsetAdjustmentBehavior="always"
        columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
        ItemSeparatorComponent={columns > 1 ? GridRowSeparator : undefined}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.headerWrap}>
            <DiscoveryHeading
              eyebrow="The catalogue"
              title="Discover"
              body="Find a film, follow a series, or see what’s coming up."
            />
            <DiscoveryInput
              ref={searchInput}
              label="Search films and series"
              leadingIcon="search-outline"
              value={query}
              onChangeText={setQuery}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              returnKeyType="search"
              trailingAction={query.length > 0 ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  haptic="selection"
                  onPress={clearSearch}
                  style={styles.clearSearch}>
                  <Ionicons name="close-circle-outline" size={20} color={colors.textSecondary} />
                </PressScale>
              ) : null}
            />

            <View style={styles.shortcuts}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Release calendar"
                haptic="selection"
                onPress={() => router.push('/calendar')}
                containerStyle={styles.shortcutWrap}
                style={styles.shortcut}>
                <Ionicons name="calendar-outline" size={18} color={colors.gold} />
                <Text style={styles.shortcutText}>Release calendar</Text>
              </PressScale>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Shuffle a title"
                accessibilityHint="Opens a random title from the current results"
                accessibilityState={{ disabled: !canShuffle }}
                haptic="selection"
                disabled={!canShuffle}
                onPress={() => {
                  const pick = results[Math.floor(Math.random() * results.length)];
                  router.push(`/${pick.mediaType}/${pick.id}`);
                }}
                containerStyle={styles.shortcutWrap}
                style={[styles.shortcut, !canShuffle && styles.shortcutDisabled]}>
                <Ionicons name="shuffle-outline" size={19} color={colors.gold} />
                <Text style={styles.shortcutText}>Shuffle a title</Text>
              </PressScale>
            </View>

            {!searchActive ? (
              <>
                {user ? (
                  !recommendations ? (
                    <View style={styles.forYouCard}>
                      <View style={styles.forYouIcon}>
                        <ActivityIndicator size="small" color={colors.gold} />
                      </View>
                      <View style={styles.forYouText}>
                        <Text accessibilityLiveRegion="polite" style={styles.forYouDetail}>
                          Finding recommendations from your ratings…
                        </Text>
                      </View>
                    </View>
                  ) : hasPersonalized ? (
                    <PressScale
                      accessibilityRole="button"
                      accessibilityLabel="Open Mood Match"
                      haptic="selection"
                      onPress={() => router.push('/for-you')}
                      style={styles.forYouCard}>
                      <View style={styles.forYouIcon}>
                        <Ionicons name="sparkles-outline" size={18} color={colors.gold} />
                      </View>
                      <View style={styles.forYouText}>
                        <Text style={styles.forYouTitle}>Mood Match</Text>
                        <Text style={styles.forYouDetail}>
                          {recommendations.tasteDna?.genres.length
                            ? `Because you love ${recommendations.tasteDna.genres.slice(0, 3).map((bar) => bar.label).join(' · ')}`
                            : 'Ranked by your Taste DNA'}
                        </Text>
                      </View>
                      <Ionicons name="arrow-forward" size={16} color={colors.gold} />
                    </PressScale>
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
                        <Text style={styles.forYouTitle}>Make it personal</Text>
                        <Text style={styles.forYouDetail}>Rate films in your library to get recommendations here.</Text>
                      </View>
                      <Ionicons name="arrow-forward" size={15} color={colors.gold} />
                    </PressScale>
                  )
                ) : null}

                <View style={styles.filters}>
                  <Text accessibilityRole="header" style={discoveryStyles.eyebrow}>Browse titles</Text>
                  <View style={styles.sortRow}>
                    {SORTS.filter((item) => item.key !== 'for_you' || user).map((item) => (
                      <Chip
                        key={item.key}
                        label={item.label}
                        active={effectiveSort === item.key}
                        style={styles.chip}
                        haptic
                        onPress={() => {
                          sortTouched.current = true;
                          setGenre(undefined);
                          setSort(item.key);
                        }}
                      />
                    ))}
                  </View>
                  <Text accessibilityRole="header" style={styles.filterLabel}>
                    {activeGenre ? `Genre · ${activeGenre}` : 'Genre'}
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.genreRow}>
                    <Chip label="All genres" active={!genre} style={styles.chip} haptic onPress={() => setGenre(undefined)} />
                    {offlineHome.genres.map((item) => (
                      <Chip
                        key={item.id}
                        label={item.name}
                        active={genre === item.id}
                        style={styles.chip}
                        haptic
                        onPress={() => setGenre(genre === item.id ? undefined : item.id)}
                      />
                    ))}
                  </ScrollView>
                </View>

                {collectionsQuery.data?.collections.length ? (
                  <View style={styles.collectionsWrap}>
                    <View style={styles.collectionsHeader}>
                      <Text accessibilityRole="header" style={styles.resultTitle}>Collections</Text>
                      <PressScale
                        accessibilityRole="button"
                        accessibilityLabel="See all collections"
                        haptic="selection"
                        onPress={() => router.push('/collections')}
                        style={styles.collectionsLink}>
                        <Text style={styles.collectionsAction}>See all</Text>
                        <Ionicons name="chevron-forward" size={13} color={colors.gold} />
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
                            colors={[`${collection.colors[0]}88`, colors.ink]}
                            style={StyleSheet.absoluteFill}
                          />
                          <Text style={styles.collectionTitle} numberOfLines={2}>
                            {collection.title}
                          </Text>
                          <Text style={styles.collectionMeta}>
                            {collection.count ? `${collection.count} films` : 'Curated'}
                          </Text>
                        </PressScale>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}
              </>
            ) : null}

            <View style={styles.resultsHeader}>
              <Text accessibilityRole="header" style={styles.resultTitle}>
                {searchActive ? 'Search results' : showForYou && !searchPending ? 'Picked for you' : 'Catalogue'}
              </Text>
              <Text accessibilityLiveRegion="polite" style={styles.searchMetaText}>
                {searchActive ? (
                  <>
                    {isGridLoading ? 'Searching…' : search.data?.fuzzy ? 'Closest matches for' : `${results.length} results for`}{' '}
                    <Text style={styles.searchMetaQuery}>“{searchTerm}”</Text>
                  </>
                ) : isGridLoading ? 'Loading titles…' : showForYou
                  ? `${results.length} film${results.length === 1 ? '' : 's'} ranked for you${genre ? ' in this genre' : ''}`
                  : activeGenre ? `${activeGenre} films`
                  : includeSeries ? 'Popular films and series' : 'Films'}
              </Text>
            </View>

            {error && !searchPending && results.length > 0 ? (
              <View style={styles.offlineBanner}>
                <Ionicons name="cloud-offline-outline" size={16} color={colors.gold} />
                <Text accessibilityLiveRegion="polite" style={styles.offlineText}>
                  {isUsingOfflinePicks
                    ? 'Showing offline picks — reconnect for more.'
                    : 'Some titles couldn’t load. Try again.'}
                </Text>
                <PressScale accessibilityRole="button" haptic="selection" onPress={retryResults} style={styles.offlineRetry}>
                  <Text style={styles.collectionsAction}>Retry</Text>
                </PressScale>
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
          isGridLoading ? (
            <PosterGridSkeleton
              cardWidth={cardWidth}
              gap={GRID_GAP}
              rowGap={GRID_ROW_GAP}
              count={columns * 2}
            />
          ) : (
            <View style={styles.emptyPanel}>
              {error ? (
                <EmptyState
                  icon="cloud-offline-outline"
                  title={searchActive ? 'Couldn’t load search results' : 'Couldn’t load titles'}
                  body={searchActive ? 'We couldn’t find an offline match. Reconnect and try again.' : 'Reconnect to browse the catalogue.'}
                  actionLabel="Try again"
                  onAction={retryResults}
                  compact
                />
              ) : (
                <EmptyState
                  icon="film-outline"
                  title={showForYou ? 'Nothing in this corner yet' : 'Nothing found'}
                  body={
                    searchActive
                      ? 'Try a shorter title or check the spelling.'
                      : showForYou && genre
                        ? 'Your taste profile has no strong match in this genre yet. Try another or explore all films.'
                        : 'Nothing matches this filter right now.'
                  }
                  actionLabel={searchActive ? 'Clear search' : genre ? 'Clear genre' : undefined}
                  onAction={searchActive ? clearSearch : genre ? () => setGenre(undefined) : undefined}
                  compact
                />
              )}
            </View>
          )
        }
        ListFooterComponent={
          searchPending ? undefined : activeMoreError ? (
            <View style={styles.moreErrorWrap}>
              <Text accessibilityLiveRegion="polite" style={styles.moreErrorText}>{activeMoreError}</Text>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Try loading more titles again"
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
              accessibilityLabel={isSearching ? 'Load more results' : 'Load more films'}
              accessibilityState={{ busy: loadingMore, disabled: loadingMore }}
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
                  <Text style={styles.loadMoreText}>{isSearching ? 'Load more results' : 'Load more films'}</Text>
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
  list: { width: '100%', maxWidth: 1100, alignSelf: 'center' },
  gridRow: {
    columnGap: GRID_GAP,
    alignItems: 'flex-start',
  },
  gridRowGap: {
    height: GRID_ROW_GAP,
  },
  headerWrap: { gap: spacing.lg, paddingBottom: GRID_ROW_GAP },
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  shortcutWrap: { flexGrow: 1, flexBasis: 132 },
  shortcut: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  shortcutText: { flex: 1, minWidth: 0, color: colors.text, fontFamily: fonts.semibold, fontSize: 12.5 },
  shortcutDisabled: { opacity: 0.45 },
  clearSearch: { width: touchTarget, minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
  forYouCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    minHeight: touchTarget,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  forYouIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldTint,
  },
  forYouText: { flex: 1, minWidth: 0, gap: 2 },
  forYouTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 14 },
  forYouDetail: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 12, lineHeight: 17 },
  filters: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  filterLabel: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 12 },
  chip: { minHeight: touchTarget },
  sortRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  genreRow: { gap: spacing.sm },
  collectionsWrap: { gap: spacing.xs },
  collectionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  collectionsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: touchTarget,
    paddingHorizontal: spacing.xs,
  },
  collectionsAction: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  collectionRow: { gap: spacing.sm },
  collectionCard: {
    width: 180,
    minHeight: 104,
    borderRadius: radius.lg,
    overflow: 'hidden',
    padding: 10,
    justifyContent: 'flex-end',
    gap: 2,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  collectionTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 19,
  },
  collectionMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10.5,
  },
  resultsHeader: { gap: spacing.xs },
  resultTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 25, lineHeight: 28 },
  searchMetaText: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  searchMetaQuery: { color: colors.text, fontFamily: fonts.semibold },
  emptyPanel: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
    backgroundColor: colors.goldWash,
  },
  offlineText: { flex: 1, minWidth: 0, color: colors.textSecondary, fontFamily: fonts.body, fontSize: 12 },
  offlineRetry: { minHeight: touchTarget, justifyContent: 'center', paddingHorizontal: spacing.sm },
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
    minHeight: touchTarget,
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
