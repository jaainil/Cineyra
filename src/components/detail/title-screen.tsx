import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Linking,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Extrapolation,
  css,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DetailBackButton, DetailUnavailable, detailStyles } from '@/components/detail/detail-layout';
import { EpisodesSection } from '@/components/detail/episodes-section';
import { ReviewsSection, useReviewsSectionState } from '@/components/detail/reviews-section';
import { WatchedToast } from '@/components/detail/watched-toast';
import { Avatar } from '@/components/ui/avatar';
import { CommunityPulse } from '@/components/ui/community-pulse';
import { HeroArtwork } from '@/components/ui/hero-artwork';
import { MovieRail } from '@/components/ui/movie-rail';
import { PressScale, triggerHaptic } from '@/components/ui/press-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { Swap } from '@/components/ui/swap';
import { CSS_EASE_OUT, transitions } from '@/constants/motion';
import { colors, fonts, backdropUrl, posterUrl, radius, touchTarget } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { useLoadReveal } from '@/hooks/use-load-reveal';
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus';
import { availableReminderOptions, useReleaseReminder } from '@/lib/release-reminder';
import { useAuth } from '@/lib/auth-context';
import { createEpisodeStore } from '@/lib/episode-store';
import { compactNumber, countryName, formatDate, formatRuntime, formatUsd, releaseYear } from '@/lib/format';
import { useLibraryActions, useLibraryEntry, useLibrarySelector } from '@/lib/library-context';
import { offlineDetail } from '@/lib/offline';
import { providerLink } from '@/lib/provider-link';
import { getReleaseStatus } from '@/lib/release';
import type { Verdict } from '@/lib/verdict';
import type {
  CastMember, CollectionInfo, CommunityStats, CrewMember, Genre, MediaKind, MovieDetail, MovieSummary,
  ProductionCompany, ProductionCountry, Review, WatchProvider,
} from '@/types/movie';
import type { Episode, EpisodeInfo, Network, ShowDetail } from '@/types/tv';

/** What helps someone decide comes first; reference details come last. */
const SECTION_ORDER = [
  'episode-tracker', 'episodes', 'providers', 'cast', 'community', 'crew',
  'collection', 'facts', 'networks', 'companies', 'similar',
];

const NO_EPISODES: Episode[] = [];
// High enough that the community charts, not just the card's heading, are on screen.
const VIEWABILITY = { viewAreaCoveragePercentThreshold: 40 };
const NO_SEASONS: ShowDetail['seasons'] = [];

type Detail = {
  id: number;
  mediaType: MediaKind;
  title: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string | null;
  voteAverage: number;
  voteCount: number;
  popularity: number;
  runtime: number;
  tagline: string | null;
  status: string;
  genres: Genre[];
  cast: CastMember[];
  crew: CrewMember[];
  productionCompanies: ProductionCompany[];
  providers: WatchProvider[];
  trailerKey: string | null;
  similar: MovieSummary[];
  community?: CommunityStats | null;
  numberOfSeasons?: number;
  seasons?: ShowDetail['seasons'];
  creators?: { id: number; name: string }[];
  budget?: number;
  revenue?: number;
  productionCountries?: ProductionCountry[];
  originCountry?: string[];
  collection?: CollectionInfo | null;
  firstAirDate?: string | null;
  lastAirDate?: string | null;
  lastEpisodeToAir?: EpisodeInfo | null;
  nextEpisodeToAir?: EpisodeInfo | null;
  numberOfEpisodes?: number;
  episodeRunTime?: number[];
  inProduction?: boolean;
  networks?: Network[];
};

const heartPop = css.create({
  heart: {
    transitionProperty: 'transform',
    transitionDuration: 220,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

/** Next dated release to follow: film release, series premiere, episode, or season. */
function nextReleaseDate(detail: Detail): string | null {
  if (detail.mediaType !== 'tv') return detail.releaseDate;
  const candidates = [
    detail.releaseDate,
    detail.nextEpisodeToAir?.airDate,
    ...(detail.seasons ?? []).map((season) => season.airDate),
  ].filter((date): date is string => !!date && getReleaseStatus(date).kind === 'upcoming');
  return candidates.sort()[0] ?? detail.releaseDate;
}

function showAsMovie(show: ShowDetail['similar'][number]): MovieSummary {
  return {
    id: show.id,
    mediaType: 'movie',
    title: show.title,
    overview: '',
    posterPath: show.posterPath,
    backdropPath: null,
    releaseDate: show.releaseDate,
    voteAverage: 0,
    voteCount: 0,
    genreIds: [],
    originalLanguage: 'en',
    popularity: 0,
  };
}

export default function TitleScreen({ mediaType, id, initialSeason }: {
  mediaType: MediaKind;
  id: number;
  initialSeason?: number;
}) {
  const movieId = id;
  const insets = useSafeAreaInsets();
  const { width, height } = useLayoutDimensions();
  const wide = width >= 720;
  const hasId = Number.isSafeInteger(movieId) && movieId > 0;
  const heroHeight = wide
    ? Math.min(620, Math.max(480, width * 0.42))
    : Math.min(600, Math.max(420, height * 0.62));
  const barHeight = insets.top + 60;
  const reducedMotion = useReducedMotion();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  // The bar turns solid and names the title once the hero has scrolled away.
  const barFill = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [heroHeight * 0.35, heroHeight * 0.7], [0, 1], Extrapolation.CLAMP),
  }));
  const barTitle = useAnimatedStyle(() => {
    const shown = interpolate(scrollY.value, [heroHeight * 0.8, heroHeight], [0, 1], Extrapolation.CLAMP);
    return { opacity: shown, transform: [{ translateY: reducedMotion ? 0 : (1 - shown) * 10 }] };
  });
  const { user, isLoading: authLoading } = useAuth();
  const {
    toggleWatchlist, toggleWatched, toggleFavorite, refreshIfStale, refresh: refreshLibrary,
  } = useLibraryActions();
  const entry = useLibraryEntry(mediaType, id);
  const libraryLoaded = useLibrarySelector((state) => state.hasLoaded);
  const libraryError = useLibrarySelector((state) => state.loadError);
  const isMovie = mediaType === 'movie';

  const movieQuery = useApi<MovieDetail>(
    isMovie && hasId ? `/api/movies/${movieId}` : null
  );
  const showQuery = useApi<ShowDetail>(
    !isMovie && hasId ? `/api/tv/${movieId}` : null
  );
  const reviewsQuery = useApi<{ reviews: Review[] }>(
    hasId ? `/api/reviews?movieId=${movieId}&mediaType=${mediaType}` : null
  );
  const viewerId = user?.id;
  const episodeStore = useMemo(
    () => !isMovie && viewerId && hasId ? createEpisodeStore(movieId) : null,
    [isMovie, viewerId, hasId, movieId],
  );
  useEffect(() => {
    void episodeStore?.load();
  }, [episodeStore]);
  const [season, setSeason] = useState<number | undefined>(initialSeason);

  const detail: Detail | null = useMemo(() => {
    if (isMovie) {
      const movie = movieQuery.data ?? offlineDetail(movieId);
      return movie ? { ...movie, mediaType: 'movie' } : null;
    }
    const show = showQuery.data;
    if (!show) return null;
    return {
      ...show,
      mediaType: 'tv',
      similar: show.similar.map(showAsMovie),
      numberOfSeasons: show.numberOfSeasons,
    };
  }, [isMovie, movieQuery.data, showQuery.data, movieId]);

  const reviews = reviewsQuery.data?.reviews ?? [];
  const myReview = reviews.find((review) => review.isMine);
  const reviewsSectionState = useReviewsSectionState();
  const release = getReleaseStatus(detail?.releaseDate);
  const isAnnounced = detail && !detail.releaseDate
    && ['Planned', 'In Production', 'Post Production'].includes(detail.status);
  const unreleased = release.kind === 'upcoming' || !!isAnnounced;
  const scheduledRelease = detail ? getReleaseStatus(nextReleaseDate(detail)) : release;
  const releaseReminder = useReleaseReminder(mediaType, movieId, !!user && scheduledRelease.kind === 'upcoming');
  const libraryUnavailable = !!user && !libraryLoaded && !!libraryError;
  const actionsLoading = authLoading || (!!user && (
    (!libraryLoaded && !libraryError)
    || (!unreleased && reviewsQuery.isLoading)
    || (unreleased && releaseReminder.loading)
  ));
  const reviewUnavailable = !!user && !reviewsQuery.data && !!reviewsQuery.error;
  const selectedSeason =
    detail?.seasons?.find((item) => item.number === season) ??
    detail?.seasons?.find((item) => item.number > 0) ??
    detail?.seasons?.[0];
  const episodesQuery = useApi<{ episodes: Episode[] }>(
    !isMovie && hasId && selectedSeason
      ? `/api/tv/${movieId}?season=${selectedSeason.number}`
      : null
  );
  const seasonEpisodes = episodesQuery.data?.episodes ?? NO_EPISODES;
  const [actionError, setActionError] = useState('');
  const [reviewPrompt, setReviewPrompt] = useState(false);
  const [pulseSeen, setPulseSeen] = useState(false);
  const contentEntering = useLoadReveal(!detail);

  const manuallyWatched = entry?.tvManuallyWatched ?? (entry?.status === 'watched');
  const titleStatus = entry?.status;

  useRefreshOnFocus(() => {
    reviewsQuery.refresh();
    movieQuery.refresh();
    showQuery.refresh();
    void episodeStore?.load();
    void refreshIfStale();
  }, `${mediaType}:${movieId}`);

  // Stable for the list's lifetime, as FlatList requires.
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: { key: string }[] }) => {
    if (viewableItems.some((item) => item.key === 'community')) setPulseSeen(true);
  }, []);

  function requireAuth() {
    if (!user) {
      router.push('/sign-in');
      return false;
    }
    return true;
  }

  // Library changes show at once and roll back if saving fails, so these
  // handlers never lock the buttons while a request is in flight.
  async function onWatchlist() {
    if (!detail || !requireAuth()) return;
    setActionError('');
    const result = await toggleWatchlist(detail);
    if (!result.ok && !result.needsAuth) {
      setActionError(result.error ?? 'Could not update your watchlist.');
      triggerHaptic('error');
    }
  }

  async function onWatched() {
    if (!detail || unreleased || actionsLoading || libraryUnavailable || !requireAuth()) return;
    setActionError('');
    setReviewPrompt(!manuallyWatched && !myReview && !reviewUnavailable);
    const result = await toggleWatched(detail);
    if (result.ok) return;
    setReviewPrompt(false);
    if (!result.needsAuth) {
      setActionError(result.error ?? 'Could not update watched status.');
      triggerHaptic('error');
    }
  }

  async function onFavorite() {
    if (!detail || !requireAuth()) return;
    setActionError('');
    const result = await toggleFavorite(detail);
    if (!result.ok && !result.needsAuth) {
      setActionError(result.error ?? 'Could not update your favourite.');
      triggerHaptic('error');
    }
  }

  function openReview(verdict?: Verdict) {
    if (!detail || actionsLoading || reviewUnavailable || !requireAuth()) return;
    router.push({
      pathname: '/write-review',
      params: {
        mediaType,
        movieId: String(detail.id),
        title: detail.title,
        posterPath: detail.posterPath ?? '',
        releaseDate: detail.releaseDate ?? '',
        watchedOn: (myReview?.watchedAt ?? entry?.watchedAt)?.slice(0, 10) ?? '',
        rating: String(myReview?.rating ?? 0),
        initialBody: myReview?.body ?? '',
        genres: detail.genres
          .slice(0, 4)
          .map((genre) => genre.name)
          .join('|'),
        genreRatings: JSON.stringify(myReview?.genreRatings ?? {}),
        vibes: myReview?.vibes?.join('|') ?? '',
        verdict: verdict ?? myReview?.verdict ?? '',
        tagged: JSON.stringify(myReview?.tagged ?? []),
      },
    });
  }

  function openTrailer() {
    if (!detail?.trailerKey) return;
    void Haptics.selectionAsync();
    void WebBrowser.openBrowserAsync(
      `https://www.youtube.com/watch?v=${encodeURIComponent(detail.trailerKey)}`
    );
  }

  // Handed to the system, not the in-app browser, so an installed app can take it.
  function openProvider(provider: WatchProvider) {
    if (!detail) return;
    void Linking.openURL(providerLink(provider, detail.title)).catch(() => {});
  }

  async function share() {
    if (!detail) return;
    try {
      const year = releaseYear(detail.releaseDate);
      const title = year === '—' ? detail.title : `${detail.title} (${year})`;
      await Share.share({
        message: `${title} — tracked on Cineyra. https://www.themoviedb.org/${mediaType}/${detail.id}`,
      });
    } catch {
      // Sharing was dismissed.
    }
  }

  if (!detail) {
    const loading = isMovie ? movieQuery.isLoading : showQuery.isLoading;
    const loadError = isMovie ? movieQuery.error : showQuery.error;
    const retry = isMovie ? movieQuery.refresh : showQuery.refresh;
    if (!loading) {
      return (
        <DetailUnavailable
          error={loadError}
          onRetry={retry}
          fallback="/discover"
          icon={isMovie ? 'film-outline' : 'tv-outline'}
          retryTitle={isMovie ? 'Couldn’t load this film' : 'Couldn’t load this series'}
          missingTitle={isMovie ? 'Film not found' : 'Series not found'}
          missingBody="This title isn’t listed in the catalog."
        />
      );
    }

    return (
      <View style={detailStyles.root}>
        <View
          accessible
          accessibilityLabel={isMovie ? 'Loading film details' : 'Loading series details'}
          accessibilityState={{ busy: true }}
          style={[styles.hero, { minHeight: heroHeight }]}>
          <View style={[detailStyles.frame, styles.heroContent, wide && styles.heroContentWide]}>
            <View style={styles.identity}>
            <Skeleton width={wide ? 168 : 120} height={wide ? 252 : 180} radius={radius.lg} />
            <View style={styles.titleText}>
              <Skeleton width="80%" height={wide ? 62 : 46} />
              <Skeleton width="55%" height={14} />
              <Skeleton width="40%" height={30} />
            </View>
            </View>
          </View>
        </View>
        <View style={[detailStyles.frame, styles.main]}>
          <View style={styles.actionRow}>
            {[0, 1, 2].map((item) => (
              <View key={item} style={[styles.action, wide && styles.actionWide]}>
                <Skeleton width={54} height={54} radius={27} />
                <Skeleton width={56} height={12} />
              </View>
            ))}
          </View>
          <Skeleton width="100%" height={96} radius={radius.lg} />
        </View>
        <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
          <View style={[detailStyles.frame, styles.barRow]}>
            <DetailBackButton fallback="/discover" overlay />
          </View>
        </View>
      </View>
    );
  }

  const backdrop = backdropUrl(detail.backdropPath, wide ? 'w1280' : 'w780');
  const poster = posterUrl(detail.posterPath, 'w500');
  const artwork = backdrop ?? posterUrl(detail.posterPath, 'w780');
  const announced = !detail.releaseDate && ['Planned', 'In Production', 'Post Production'].includes(detail.status);
  const releaseNote = release.kind === 'upcoming'
    ? `Releases in ${release.days} ${release.days === 1 ? 'day' : 'days'}`
    : release.kind === 'new' ? 'New release'
    : announced ? 'Announced · Date to be confirmed' : null;
  const runtime = formatRuntime(detail.runtime);
  const year = releaseYear(detail.releaseDate);
  const genres = detail.genres.slice(0, 3).map((genre) => genre.name).join(' · ');
  const directors = detail.crew.filter((person) => person.job === 'Director');
  const creators = detail.creators ?? [];
  const keyCrew = detail.crew;
  const noun = isMovie ? 'film' : 'series';
  const metaRuntime = isMovie
    ? runtime
    : detail.numberOfSeasons
      ? `${detail.numberOfSeasons} ${detail.numberOfSeasons === 1 ? 'season' : 'seasons'}`
      : null;
  const reminderOptions =
    scheduledRelease.kind === 'upcoming' && scheduledRelease.days !== null
      ? availableReminderOptions(scheduledRelease.days, releaseReminder.reminder?.leadDays)
      : [];
  const community = detail.community;
  const communityCount = community?.ratingCount ?? 0;
  const communityRating = community?.averageRating ?? 0;
  const originCountries = (detail.originCountry ?? [])
    .map((code) => countryName(code))
    .filter(Boolean)
    .join(', ');
  const producedIn = (detail.productionCountries ?? []).map((country) => country.name).join(', ');
  const episodeLength = detail.episodeRunTime?.length
    ? detail.episodeRunTime.map((minutes) => formatRuntime(minutes)).filter(Boolean).join(' · ')
    : null;
  const collectionArtwork = detail.collection
    ? posterUrl(detail.collection.backdropPath ?? detail.collection.posterPath, 'w780')
    : null;

  const scores = communityCount || detail.voteCount > 0 ? (
    <View style={styles.scores}>
      {communityCount ? (
        <Score value={communityRating} source="Cineyra" count={communityCount} lead />
      ) : null}
      {detail.voteCount > 0 ? (
        <Score value={detail.voteAverage} source="TMDB" count={detail.voteCount} lead={!communityCount} />
      ) : null}
    </View>
  ) : null;

  // Keep the hero/actions in the header; mount lower sections only as the
  // list window approaches them rather than mounting all artwork on entry.
  const detailSections: { key: string; visible: boolean; render: () => ReactNode }[] = [
    { key: 'collection', visible: Boolean(isMovie && detail.collection), render: () => isMovie && detail.collection ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Part of the collection</Text>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={`${detail.collection.name}. View all films`}
                haptic="selection"
                scaleTo={0.985}
                onPress={() => router.push(`/collection/${detail.collection?.id}`)}
                style={styles.collectionCard}>
                {collectionArtwork ? (
                  <Image
                    source={{ uri: collectionArtwork }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={200}
                    recyclingKey={`collection:${detail.id}:${detail.collection.id}`}
                  />
                ) : null}
                <LinearGradient
                  colors={['rgba(12,12,13,0.10)', 'rgba(12,12,13,0.88)']}
                  style={StyleSheet.absoluteFill}
                />
                <Text style={styles.collectionName} numberOfLines={2}>{detail.collection.name}</Text>
                <View style={styles.collectionAction}>
                  <Text style={styles.collectionActionText}>View all films</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.gold} />
                </View>
              </PressScale>
            </View>
          ) : null },
    { key: 'networks', visible: Boolean(!isMovie && detail.networks?.length), render: () => !isMovie && detail.networks?.length ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Network</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.rail}
                contentContainerStyle={[styles.railContent, styles.networkRow]}>
                {detail.networks.map((network) => (
                  <View key={network.id} style={styles.network}>
                    {network.logoPath ? (
                      <View style={styles.networkLogoWrap}>
                        <Image
                          source={{ uri: posterUrl(network.logoPath, 'w185') ?? '' }}
                          style={styles.networkLogo}
                          contentFit="contain"
                          cachePolicy="memory-disk"
                          transition={200}
                          recyclingKey={`network:${network.id}`}
                        />
                      </View>
                    ) : (
                      <View style={[styles.networkLogoWrap, styles.networkLogoFallback]}>
                        <Ionicons name="tv-outline" size={16} color={colors.textFaint} />
                      </View>
                    )}
                    <Text style={styles.networkName} numberOfLines={2}>
                      {network.name}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          ) : null },
    { key: 'episode-tracker', visible: Boolean(!isMovie && (detail.lastEpisodeToAir || detail.nextEpisodeToAir)), render: () => !isMovie && (detail.lastEpisodeToAir || detail.nextEpisodeToAir) ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Episode tracker</Text>
              {detail.nextEpisodeToAir ? (
                <EpisodeCallout label="Next episode" episode={detail.nextEpisodeToAir} />
              ) : null}
              {detail.lastEpisodeToAir ? (
                <EpisodeCallout label="Last aired" episode={detail.lastEpisodeToAir} />
              ) : null}
            </View>
          ) : null },
    { key: 'episodes', visible: !isMovie, render: () => (
      <EpisodesSection
        showId={detail.id}
        store={episodeStore}
        seasons={detail.seasons ?? NO_SEASONS}
        season={selectedSeason}
        onSeasonChange={setSeason}
        posterPath={detail.posterPath}
        releaseDate={detail.releaseDate}
        unreleased={unreleased}
        episodes={seasonEpisodes}
        loading={episodesQuery.isLoading}
        loaded={!!episodesQuery.data}
        error={episodesQuery.error}
        onRetry={episodesQuery.refresh}
      />
    ) },
    { key: 'providers', visible: Boolean(detail.providers.length), render: () => (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Where to watch</Text>
              <View style={styles.providerPanel}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.rail}
                contentContainerStyle={[styles.railContent, styles.providerRow]}>
                {detail.providers.map((provider) => (
                  <PressScale
                    key={provider.id}
                    accessibilityRole="link"
                    accessibilityLabel={`${provider.url ? 'Watch' : 'Find'} ${detail.title} on ${provider.name}`}
                    haptic="selection"
                    onPress={() => openProvider(provider)}
                    style={styles.provider}>
                    {provider.logoPath ? (
                      <Image
                        source={{ uri: posterUrl(provider.logoPath, 'w185') ?? '' }}
                        style={styles.providerLogo}
                        contentFit="cover"
                        transition={200}
                        recyclingKey={`provider:${provider.id}`}
                      />
                    ) : (
                      <View style={[styles.providerLogo, styles.providerFallback]}>
                        <Ionicons name="tv-outline" size={16} color={colors.textFaint} />
                      </View>
                    )}
                    <Text style={styles.providerName} numberOfLines={2}>
                      {provider.name}
                    </Text>
                  </PressScale>
                ))}
              </ScrollView>
              <Text style={styles.providerCredit}>Availability by JustWatch</Text>
              </View>
            </View>
          ) },
    { key: 'facts', visible: true, render: () => (
      <View style={styles.section}>
        <Text accessibilityRole="header" style={detailStyles.sectionTitle}>
          {isMovie ? 'At a glance' : 'Series facts'}
        </Text>
        <View style={styles.factGrid}>
          <Fact label="Status" value={detail.status} />
          {isMovie ? (
            <>
              <Fact label="Release date" value={formatDate(detail.releaseDate)} />
              <Fact label="Runtime" value={runtime} />
              <Fact label="Popularity" value={detail.popularity ? compactNumber(detail.popularity) : null} />
              <Fact label="Budget" value={formatUsd(detail.budget)} />
              <Fact label="Box office" value={formatUsd(detail.revenue)} />
            </>
          ) : (
            <>
              <Fact label="First aired" value={formatDate(detail.firstAirDate)} />
              <Fact label="Last aired" value={unreleased ? null : formatDate(detail.lastAirDate)} />
              <Fact label="Seasons" value={detail.numberOfSeasons ? String(detail.numberOfSeasons) : null} />
              <Fact label="Episodes" value={detail.numberOfEpisodes ? String(detail.numberOfEpisodes) : null} />
              <Fact label="Episode length" value={episodeLength} />
              <Fact label="In production" value={detail.inProduction ? 'Yes' : 'No'} />
            </>
          )}
          <Fact label="Origin" value={originCountries} />
          {producedIn !== originCountries ? <Fact label="Produced in" value={producedIn} /> : null}
        </View>
      </View>
    ) },
    { key: 'cast', visible: Boolean(detail.cast.length), render: () => detail.cast.length ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Cast</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.rail}
                contentContainerStyle={[styles.railContent, styles.castRow]}>
                {detail.cast.slice(0, 14).map((person) => (
                  <PressScale
                    key={`${person.id}-${person.order}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${person.name} as ${person.character}. View filmography`}
                    haptic="selection"
                    onPress={() => router.push(`/person/${person.id}`)}
                    style={styles.castCard}>
                    {person.profilePath ? (
                      <Image
                        source={{ uri: posterUrl(person.profilePath, 'w185') ?? '' }}
                        style={styles.castImage}
                        contentFit="cover"
                        transition={200}
                      />
                    ) : (
                      <View style={[styles.castImage, styles.castFallback]}>
                        <Avatar name={person.name} size={44} />
                      </View>
                    )}
                    <Text style={styles.castName} numberOfLines={2}>
                      {person.name}
                    </Text>
                    <Text style={styles.castRole} numberOfLines={1}>
                      {person.character}
                    </Text>
                  </PressScale>
                ))}
              </ScrollView>
            </View>
          ) : null },
    { key: 'crew', visible: Boolean(keyCrew.length), render: () => keyCrew.length ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Key crew</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.rail}
                contentContainerStyle={[styles.railContent, styles.crewRow]}>
                {keyCrew.map((person) => (
                  <PressScale
                    key={`${person.id}-${person.job}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${person.name}, ${person.job}. View filmography`}
                    haptic="selection"
                    onPress={() => router.push(`/person/${person.id}`)}
                    style={styles.crewCard}>
                    {person.profilePath ? (
                      <Image
                        source={{ uri: posterUrl(person.profilePath, 'w185') ?? '' }}
                        style={styles.crewImage}
                        contentFit="cover"
                        transition={200}
                      />
                    ) : (
                      <View style={[styles.crewImage, styles.castFallback]}>
                        <Avatar name={person.name} size={36} />
                      </View>
                    )}
                    <Text style={styles.crewName} numberOfLines={2}>
                      {person.name}
                    </Text>
                    <Text style={styles.crewRole} numberOfLines={1}>
                      {person.job}
                    </Text>
                  </PressScale>
                ))}
              </ScrollView>
            </View>
          ) : null },
    { key: 'companies', visible: Boolean(detail.productionCompanies.length), render: () => detail.productionCompanies.length ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Production</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.rail}
                contentContainerStyle={[styles.railContent, styles.companyRow]}>
                {detail.productionCompanies.map((company) => (
                  <PressScale
                    key={company.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${company.name}. View production house`}
                    haptic="selection"
                    onPress={() => router.push(`/company/${company.id}`)}
                    style={styles.companyCard}>
                    {company.logoPath ? (
                      <View style={styles.companyLogoWrap}>
                        <Image
                          source={{ uri: posterUrl(company.logoPath, 'w185') ?? '' }}
                          style={styles.companyLogo}
                          contentFit="contain"
                          transition={200}
                        />
                      </View>
                    ) : (
                      <View style={[styles.companyLogoWrap, styles.companyLogoFallback]}>
                        <Ionicons name="business-outline" size={20} color={colors.textFaint} />
                      </View>
                    )}
                    <Text style={styles.companyName} numberOfLines={2}>
                      {company.name}
                    </Text>
                  </PressScale>
                ))}
              </ScrollView>
            </View>
          ) : null },
    { key: 'community', visible: true, render: () => (<View style={styles.communitySection}>
            <CommunityPulse stats={community} visible={pulseSeen} />
            <ReviewsSection
              reviews={reviews}
              state={reviewsSectionState}
              loading={reviewsQuery.isLoading}
              error={reviewsQuery.error}
              onRetry={reviewsQuery.refresh}
              onWrite={() => openReview()}
              noun={noun}
              canWrite={!unreleased}
              writePending={actionsLoading}
              writeUnavailable={reviewUnavailable}
            />
          </View>) },
    { key: 'similar', visible: Boolean(detail.similar.length), render: () => detail.similar.length ? (
            <View style={styles.similarWrap}>
              <MovieRail
                title="More like this"
                movies={detail.similar}
                mediaType={mediaType}
                cardWidth={124}
              />
            </View>
          ) : null },
  ]
    .filter((section) => section.visible)
    .sort((a, b) => SECTION_ORDER.indexOf(a.key) - SECTION_ORDER.indexOf(b.key));

  return (
    <Animated.View key="loaded" entering={contentEntering} style={detailStyles.root}>
      <Animated.FlatList
        data={detailSections}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={VIEWABILITY}
        keyExtractor={(section) => section.key}
        renderItem={({ item }) => <View style={[detailStyles.frame, styles.detailRow]}>{item.render()}</View>}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        windowSize={5}
        removeClippedSubviews={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 48 }}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={<>
        <View style={[styles.hero, { minHeight: artwork ? heroHeight : barHeight + 160 }]}>
          <HeroArtwork
            scrollY={scrollY}
            height={artwork ? heroHeight : barHeight + 160}
            overlay={
              <LinearGradient
                colors={['rgba(12,12,13,0.10)', 'rgba(12,12,13,0.06)', 'rgba(12,12,13,0.74)', colors.ink]}
                locations={[0, 0.3, 0.68, 1]}
                style={StyleSheet.absoluteFill}
              />
            }>
          {artwork ? (
            <Image
              source={{ uri: artwork }}
              style={backdrop ? StyleSheet.absoluteFill : styles.blurredArt}
              contentFit="cover"
              contentPosition={backdrop ? 'center' : 'top center'}
              // A poster has its title printed on it; soften it behind ours.
              blurRadius={backdrop ? 0 : 24}
              cachePolicy="memory-disk"
              recyclingKey={`backdrop:${mediaType}:${detail.id}:${artwork}`}
              transition={reducedMotion ? 0 : 180}
            />
          ) : null}
          </HeroArtwork>
          <View
            style={[
              detailStyles.frame, styles.heroContent, wide && styles.heroContentWide,
              { paddingTop: barHeight + 40 },
            ]}>
            <View style={styles.identity}>
              <View style={[styles.posterWrap, wide && styles.posterWrapWide]}>
                {poster ? (
                  <Image
                    source={{ uri: poster }}
                    style={styles.poster}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    recyclingKey={`poster:${mediaType}:${detail.id}:${poster}`}
                    transition={reducedMotion ? 0 : 200}
                  />
                ) : (
                  <View style={[styles.poster, styles.posterFallback]}>
                    <Ionicons name={isMovie ? 'film-outline' : 'tv-outline'} size={26} color={colors.textFaint} />
                  </View>
                )}
              </View>
            <View style={styles.titleText}>
              {releaseNote ? (
                <View style={styles.releaseNote}>
                  <View style={styles.releaseDot} />
                  <Text style={styles.releaseNoteText}>{releaseNote}</Text>
                </View>
              ) : null}
              <Text accessibilityRole="header" style={[
                detailStyles.heading, styles.title,
                detail.title.length > 26 && styles.titleLong, wide && styles.titleWide,
              ]}>
                {detail.title}
              </Text>
              <Text style={styles.meta}>
                {[isMovie ? 'Film' : 'Series', year !== '—' ? year : null, metaRuntime].filter(Boolean).join(' · ')}
              </Text>
              {genres ? <Text style={styles.meta}>{genres}</Text> : null}
              {wide ? scores : null}
            </View>
            </View>
            {wide ? null : scores}
          </View>
        </View>

        <View style={[detailStyles.frame, styles.main]}>
          <View style={[styles.actions, wide && styles.actionsWide]}>
            {detail.trailerKey ? (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Watch trailer"
                onPress={openTrailer}
                style={styles.trailer}>
                <Ionicons name="play" size={18} color={colors.ink} />
                <Text style={styles.trailerText}>Watch trailer</Text>
              </PressScale>
            ) : null}
            <View style={styles.actionRow}>
              <ActionButton
                wide={wide}
                icon={libraryUnavailable ? 'refresh-outline' : titleStatus === 'watchlist' ? 'bookmark' : 'bookmark-outline'}
                label={libraryUnavailable ? 'Retry library' : 'Watchlist'}
                active={!libraryUnavailable && titleStatus === 'watchlist'}
                disabled={!libraryUnavailable && titleStatus === 'watched'}
                pending={actionsLoading}
                onPress={() => void (libraryUnavailable ? refreshLibrary() : onWatchlist())}
              />
              {unreleased ? (
                scheduledRelease.kind === 'upcoming' ? (
                  <ActionButton
                wide={wide}
                    icon={releaseReminder.loadFailed ? 'refresh-outline' : releaseReminder.reminder ? 'notifications' : 'notifications-outline'}
                    label={releaseReminder.loadFailed ? 'Retry reminder' : releaseReminder.reminder ? 'Reminder set' : 'Remind me'}
                    active={!!releaseReminder.reminder}
                    disabled={releaseReminder.busy}
                    pending={actionsLoading}
                    onPress={() => {
                      if (!requireAuth()) return;
                      if (releaseReminder.loadFailed) {
                        releaseReminder.refresh();
                        return;
                      }
                      const lead =
                        releaseReminder.reminder?.leadDays ?? reminderOptions[0]?.days ?? 0;
                      void releaseReminder.setLeadDays(lead);
                    }}
                  />
                ) : null
              ) : (
                <>
                  <ActionButton
                wide={wide}
                    icon={!libraryUnavailable && manuallyWatched ? 'checkmark-circle' : 'checkmark-circle-outline'}
                    label={isMovie ? 'Watched' : 'Whole show'}
                    active={!libraryUnavailable && manuallyWatched}
                    disabled={libraryUnavailable}
                    pending={actionsLoading}
                    onPress={() => void onWatched()}
                  />
                  <ActionButton
                wide={wide}
                    icon={reviewUnavailable ? 'refresh-outline' : myReview ? 'document-text' : 'create-outline'}
                    label={reviewUnavailable ? 'Retry reviews' : myReview ? 'Edit review' : 'Review'}
                    active={!!myReview}
                    pending={actionsLoading}
                    onPress={reviewUnavailable ? reviewsQuery.refresh : () => openReview()}
                  />
                </>
              )}
            </View>
          </View>
          {actionError ? (
            <Text accessibilityLiveRegion="polite" style={styles.actionErrorText}>{actionError}</Text>
          ) : null}

          <View style={styles.story}>
            {detail.tagline ? <Text style={styles.tagline}>{detail.tagline}</Text> : null}
            <Text style={styles.overview}>{detail.overview || 'No synopsis available yet.'}</Text>
            {!isMovie && creators.length ? (
              <CreditLinks prefix="Created by" people={creators} />
            ) : directors.length ? (
              <CreditLinks prefix="Directed by" people={directors} />
            ) : null}
          </View>

          {scheduledRelease.kind === 'upcoming' ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Release reminder</Text>
              <View style={styles.reminderRow}>
                {reminderOptions.map((option) => {
                  const active = releaseReminder.reminder?.leadDays === option.days;
                  return (
                    <PressScale
                      key={option.days}
                      accessibilityRole="button"
                      accessibilityState={{
                        selected: active,
                        disabled: authLoading || releaseReminder.loading || releaseReminder.busy,
                      }}
                      disabled={authLoading || releaseReminder.loading || releaseReminder.busy}
                      haptic="selection"
                      onPress={() => {
                        if (!requireAuth()) return;
                        if (releaseReminder.loadFailed) releaseReminder.refresh();
                        else void releaseReminder.setLeadDays(option.days);
                      }}
                      style={[styles.reminderChip, active && styles.reminderChipActive]}>
                      <Animated.Text
                        style={[styles.reminderText, transitions.label, active && styles.reminderTextActive]}>
                        {option.label}
                      </Animated.Text>
                    </PressScale>
                  );
                })}
              </View>
              <Text accessibilityLiveRegion="polite" style={styles.reminderHint}>
                {releaseReminder.loading ? 'Loading your reminder…'
                  : releaseReminder.loadFailed ? 'Couldn’t load your reminder. Tap an option to retry.'
                  : releaseReminder.error || (releaseReminder.reminder
                  ? 'Tap the selected option again to remove this reminder.'
                  : 'Get an in-app alert, and a device alert in the native app.')}
              </Text>
            </View>
          ) : null}
        </View>
        </>}
      />

      <View pointerEvents="box-none" style={[styles.bar, { paddingTop: insets.top + 8 }]}>
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(12,12,13,0.56)', 'rgba(12,12,13,0)']}
          style={[styles.barLayer, { height: barHeight + 32 }]}
        />
        <Animated.View pointerEvents="none" style={[styles.barLayer, { height: barHeight + 16 }, barFill]}>
          <LinearGradient
            colors={[colors.ink, colors.ink, 'rgba(12,12,13,0)']}
            locations={[0, 0.78, 1]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        <View pointerEvents="box-none" style={[detailStyles.frame, styles.barRow]}>
          <DetailBackButton overlay />
          <Animated.View
            pointerEvents="none"
            aria-hidden
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.barTitleWrap, barTitle]}>
            <Text style={styles.barTitle} numberOfLines={1}>{detail.title}</Text>
          </Animated.View>
          <View style={styles.barActions}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Share"
                haptic="selection"
                onPress={() => void share()}
                style={styles.barButton}>
                <Ionicons name="share-outline" size={17} color={colors.text} />
              </PressScale>
              {actionsLoading ? (
                <View style={styles.barButton}>
                  <Skeleton width={17} height={14} />
                </View>
              ) : libraryUnavailable ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading your library"
                  onPress={() => void refreshLibrary()}
                  style={styles.barButton}>
                  <Ionicons name="refresh-outline" size={17} color={colors.text} />
                </PressScale>
              ) : (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={entry?.favorite ? 'Remove from favourites' : 'Add to favourites'}
                accessibilityState={{ selected: !!entry?.favorite }}
                haptic="selection"
                onPress={() => void onFavorite()}
                style={[styles.barButton, entry?.favorite && styles.glassButtonActive]}>
                <Animated.View
                  style={[
                    !reducedMotion && heartPop.heart,
                    entry?.favorite && !reducedMotion && styles.heartLiked,
                  ]}>
                  <Ionicons
                    name={entry?.favorite ? 'heart' : 'heart-outline'}
                    size={17}
                    color={entry?.favorite ? colors.danger : colors.text}
                  />
                </Animated.View>
              </PressScale>
              )}
          </View>
        </View>
      </View>

      {reviewPrompt ? (
        <WatchedToast
          poster={posterUrl(detail.posterPath, 'w185')}
          onDismiss={() => setReviewPrompt(false)}
          onVerdict={(verdict) => {
            setReviewPrompt(false);
            openReview(verdict);
          }}
        />
      ) : null}
    </Animated.View>
  );
}

function CreditLinks({
  prefix,
  people,
}: {
  prefix: string;
  people: { id: number; name: string }[];
}) {
  return (
    <View style={styles.directorRow}>
      <Text style={styles.director}>{prefix}</Text>
      {people.map((person) => (
        <PressScale
          key={person.id}
          accessibilityRole="link"
          accessibilityLabel={`${person.name}, view filmography`}
          haptic="selection"
          onPress={() => router.push(`/person/${person.id}`)}
          containerStyle={styles.personLinkWrap}
          style={styles.personLinkPress}>
          <Text style={styles.personLink}>{person.name}</Text>
        </PressScale>
      ))}
    </View>
  );
}

function Score({ value, source, count, lead }: {
  value: number;
  source: string;
  count: number;
  lead?: boolean;
}) {
  return (
    <View
      accessible
      accessibilityLabel={`${source} score ${value.toFixed(1)} out of 10, ${count} ${count === 1 ? 'rating' : 'ratings'}`}
      style={styles.score}>
      <Text style={[styles.scoreValue, lead && styles.scoreValueLead]}>{value.toFixed(1)}</Text>
      <View>
        <Text style={styles.scoreSource}>{source}</Text>
        <Text style={styles.scoreCount}>{compactNumber(count)} {count === 1 ? 'rating' : 'ratings'}</Text>
      </View>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value || value === '—') return null;
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

function EpisodeCallout({ label, episode }: { label: string; episode: EpisodeInfo }) {
  return (
    <View style={styles.episodeCallout}>
      <View style={styles.episodeCalloutBadge}>
        <Text style={styles.episodeCalloutBadgeText}>{label}</Text>
      </View>
      <View style={styles.episodeCalloutBody}>
        <Text style={styles.episodeCalloutTitle} numberOfLines={2}>
          S{episode.season} E{episode.number} · {episode.title || 'Title TBA'}
        </Text>
        <Text style={styles.episodeCalloutDate}>{formatDate(episode.airDate)}</Text>
      </View>
    </View>
  );
}

function ActionButton({
  icon,
  label,
  active,
  wide,
  disabled,
  pending,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  wide: boolean;
  disabled?: boolean;
  pending?: boolean;
  onPress: () => void;
}) {
  const container = [styles.actionWrap, wide && styles.actionWide];
  if (pending) {
    return (
      <View style={container} accessibilityLabel={`Loading ${label.toLowerCase()}`}>
        <View style={styles.action}>
          <View style={styles.actionIcon}><Skeleton width={20} height={16} /></View>
          <View style={styles.actionLabelSlot}><Skeleton width={56} height={12} /></View>
        </View>
      </View>
    );
  }
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      haptic="light"
      disabled={disabled}
      onPress={onPress}
      containerStyle={container}
      style={[styles.action, disabled && styles.actionDisabled]}>
      <Animated.View style={[styles.actionIcon, transitions.surface, active && styles.actionIconActive]}>
        <Swap id={icon}>
          <Ionicons name={icon} size={22} color={active ? colors.ink : colors.text} />
        </Swap>
      </Animated.View>
      <View style={styles.actionLabelSlot}>
        <Text style={[styles.actionLabel, active && styles.actionLabelActive]} numberOfLines={1}>{label}</Text>
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  detailRow: { marginTop: 48 },
  rail: { marginHorizontal: -20 },
  railContent: { paddingHorizontal: 20 },
  hero: { backgroundColor: colors.panelInset, justifyContent: 'flex-end' },
  // Oversized so the blur's faded edges fall outside the hero.
  blurredArt: { position: 'absolute', top: -40, bottom: -40, left: -40, right: -40 },
  heroContent: { paddingBottom: 24, gap: 12 },
  heroContentWide: { paddingBottom: 32 },
  identity: { flexDirection: 'row', alignItems: 'flex-end', columnGap: 18 },
  bar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2, paddingBottom: 8 },
  barLayer: { position: 'absolute', top: 0, left: 0, right: 0 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  barTitleWrap: { flex: 1, minWidth: 0 },
  barTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 21, lineHeight: 26 },
  barActions: { flexDirection: 'row', gap: 8 },
  barButton: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(12,12,13,0.40)',
  },
  glassButtonActive: { backgroundColor: colors.panelRaised },
  heartLiked: {
    transform: [{ scale: 1.18 }],
  },
  main: { paddingTop: 4, gap: 28 },
  posterWrapWide: { width: 168, height: 252, marginRight: 12 },
  posterWrap: {
    width: 120,
    height: 180,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    backgroundColor: colors.panel,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
  },
  poster: { width: '100%', height: '100%' },
  posterFallback: { alignItems: 'center', justifyContent: 'center' },
  titleText: { flex: 1, minWidth: 0, gap: 6 },
  title: { fontSize: 42, lineHeight: 46, letterSpacing: -0.6 },
  titleLong: { fontSize: 32, lineHeight: 36, letterSpacing: -0.3 },
  titleWide: { fontSize: 72, lineHeight: 78 },
  meta: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  scores: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 28, rowGap: 8, marginTop: 10 },
  score: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  scoreValue: { color: colors.text, fontFamily: fonts.display, fontSize: 38, lineHeight: 42 },
  scoreValueLead: { color: colors.gold },
  scoreSource: { color: colors.text, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 17 },
  scoreCount: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 12, lineHeight: 16 },
  director: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 14 },
  directorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
  },
  personLinkWrap: { maxWidth: '100%' },
  personLinkPress: {
    minHeight: touchTarget,
    justifyContent: 'center',
  },
  tagline: { color: colors.text, fontFamily: fonts.displayItalic, fontSize: 27, lineHeight: 32 },
  overview: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 16, lineHeight: 26 },
  actions: { gap: 22 },
  actionsWide: { flexDirection: 'row', alignItems: 'center', gap: 32 },
  trailer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    minHeight: 54,
    paddingHorizontal: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
  },
  trailerText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 15 },
  actionRow: { flexDirection: 'row' },
  actionWrap: { flex: 1, minWidth: 0 },
  actionWide: { flex: 0, flexBasis: 'auto', width: 104 },
  action: { flexGrow: 1, alignItems: 'center', gap: 8 },
  actionIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelRaised,
  },
  actionIconActive: { backgroundColor: colors.text },
  actionLabelSlot: { minHeight: 18, justifyContent: 'center' },
  actionLabel: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  actionLabelActive: { color: colors.text, fontFamily: fonts.semibold },
  actionDisabled: { opacity: 0.45 },
  section: { gap: 16 },
  story: { gap: 12, maxWidth: 720 },
  factGrid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 48 },
  fact: {
    flexBasis: 300,
    flexGrow: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 24,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  factLabel: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  factValue: { flexShrink: 1, color: colors.text, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, textAlign: 'right' },
  collectionCard: {
    minHeight: 150,
    justifyContent: 'flex-end',
    padding: 18,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: colors.panelRaised,
  },
  collectionName: { color: colors.text, fontFamily: fonts.display, fontSize: 27, lineHeight: 31 },
  collectionAction: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  collectionActionText: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
  networkRow: { gap: 12 },
  network: { width: 78, gap: 6, alignItems: 'center' },
  networkLogoWrap: {
    width: 68,
    height: 46,
    borderRadius: radius.md,
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.text,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  networkLogo: { width: '100%', height: '100%' },
  networkLogoFallback: { backgroundColor: colors.panel },
  networkName: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 15,
  },
  episodeCallout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
  },
  episodeCalloutBadge: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.goldTint,
  },
  episodeCalloutBadgeText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12,
    letterSpacing: 0.2,
  },
  episodeCalloutBody: { flex: 1, minWidth: 0, gap: 3 },
  episodeCalloutTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 18,
  },
  episodeCalloutDate: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  releaseNote: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 28,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(12,12,13,0.50)',
  },
  releaseDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.gold },
  releaseNoteText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16 },
  reminderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  reminderChip: {
    minHeight: touchTarget,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    justifyContent: 'center',
    backgroundColor: colors.panel,
  },
  reminderChipActive: { backgroundColor: colors.text },
  reminderText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  reminderTextActive: { color: colors.ink, fontFamily: fonts.bold },
  reminderHint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 16,
  },
  providerPanel: { gap: 14 },
  providerRow: { gap: 14 },
  provider: { width: 76, gap: 8 },
  providerCredit: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 12, lineHeight: 16 },
  providerLogo: { width: 60, height: 60, borderRadius: 16, backgroundColor: colors.panel },
  providerFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  providerName: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 15,
  },
  castRow: { gap: 14 },
  castCard: { width: 112, gap: 4 },
  castImage: { width: 112, height: 150, marginBottom: 5, borderRadius: radius.lg, backgroundColor: colors.panel },
  castFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  castName: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 17,
  },
  castRole: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  personLink: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 14 },
  crewRow: { gap: 14 },
  crewCard: { width: 88, gap: 6 },
  crewImage: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.panel,
  },
  crewName: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 17,
  },
  crewRole: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  companyRow: { gap: 12 },
  companyCard: { width: 96, gap: 6 },
  companyLogoWrap: {
    width: 96,
    height: 56,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.92)',
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  companyLogo: { width: '100%', height: '100%' },
  companyLogoFallback: { backgroundColor: colors.panel },
  companyName: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 15,
  },
  communitySection: { gap: 40 },
  similarWrap: { marginHorizontal: -20 },
  actionErrorText: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
});
