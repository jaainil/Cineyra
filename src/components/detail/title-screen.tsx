import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  FlatList,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { Keyframe, css, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DetailBackButton, DetailUnavailable, detailStyles } from '@/components/detail/detail-layout';
import { ReviewsSection, useReviewsSectionState } from '@/components/detail/reviews-section';
import { Avatar } from '@/components/ui/avatar';
import { CommunityPulse } from '@/components/ui/community-pulse';
import { EmptyState } from '@/components/ui/empty-state';
import { GlassSurface } from '@/components/ui/glass-surface';
import { MovieRail } from '@/components/ui/movie-rail';
import { PressScale, triggerHaptic } from '@/components/ui/press-scale';
import { StarRating } from '@/components/ui/rating';
import { Skeleton } from '@/components/ui/skeleton';
import { CSS_EASE_OUT, DURATION, EASE_OUT } from '@/constants/motion';
import { colors, fonts, backdropUrl, posterUrl, radius, touchTarget } from '@/constants/tokens';
import { api } from '@/lib/api';
import { useApi } from '@/hooks/use-api';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus';
import { availableReminderOptions, useReleaseReminder } from '@/lib/release-reminder';
import { authSessionVersion } from '@/lib/auth-client';
import { useAuth } from '@/lib/auth-context';
import { compactNumber, countryName, formatDate, formatRuntime, formatUsd, releaseYear } from '@/lib/format';
import { useLibrary } from '@/lib/library-context';
import { offlineDetail } from '@/lib/offline';
import { getReleaseStatus } from '@/lib/release';
import type {
  CastMember, CollectionInfo, CommunityStats, CrewMember, Genre, MediaKind, MovieDetail, MovieSummary,
  ProductionCompany, ProductionCountry, Review, WatchProvider,
} from '@/types/movie';
import type { Episode, EpisodeInfo, EpisodeProgressUpdate, Network, ShowDetail, ShowProgress } from '@/types/tv';

type PendingEpisodeLog = {
  userId: string;
  season: number;
  episodes: number[];
  watchedAt: string | null;
};

const NO_EPISODES: Episode[] = [];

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
  streamingLink: string | null;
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

const TOAST_ENTER = new Keyframe({
  0: { transform: [{ translateY: 26 }] },
  100: { transform: [{ translateY: 0 }], easing: EASE_OUT },
}).duration(260);

const TOAST_EXIT = new Keyframe({
  0: { transform: [{ translateY: 0 }] },
  100: { transform: [{ translateY: 26 }], easing: EASE_OUT },
}).duration(200);

const heartPop = css.create({
  heart: {
    transitionProperty: 'transform',
    transitionDuration: 220,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

const seasonMotion = css.create({
  poster: {
    transitionProperty: ['borderColor', 'backgroundColor'],
    transitionDuration: DURATION.state,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

/** Episodes shown before the list is expanded, so sections below stay reachable. */
const EPISODE_PREVIEW_COUNT = 2;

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
  const { width, fontScale } = useLayoutDimensions();
  const wide = width >= 720;
  const stackIdentity = !wide && fontScale >= 1.4;
  const hasId = Number.isSafeInteger(movieId) && movieId > 0;
  const heroHeight = Math.min(470, Math.max(240, width * (wide ? 0.46 : 0.68)));
  const { user, isLoading: authLoading } = useAuth();
  const {
    getEntryFor, toggleWatchlist, toggleWatched, toggleFavorite, refreshIfStale,
    hasLoaded: libraryLoaded, loadError: libraryError, refresh: refreshLibrary,
  } = useLibrary();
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
  const progressQuery = useApi<ShowProgress>(
    !isMovie && user && hasId
      ? `/api/tv/progress?showId=${movieId}&limit=2000`
      : null
  );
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

  const entry = getEntryFor(mediaType, movieId);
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
  const seasonNumber = selectedSeason?.number;
  // A screen lives for one viewing session; the calendar day is fixed at mount.
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const titleReleaseDate = detail?.releaseDate ?? null;
  const airedEpisodes = useMemo(() => {
    const aired = new Set<number>();
    if (!titleReleaseDate || titleReleaseDate <= today) {
      for (const episode of seasonEpisodes) {
        if (episode.airDate && episode.airDate <= today) aired.add(episode.number);
      }
    }
    return aired;
  }, [titleReleaseDate, seasonEpisodes, today]);
  const [pendingLogs, setPendingLogs] = useState<PendingEpisodeLog[]>([]);
  const episodeQueue = useRef<{ session: number; done: Promise<void>; last: PendingEpisodeLog } | null>(null);
  const viewerId = user?.id;
  const seasonLogs = useMemo(() => {
    const logs = new Map<number, string>();
    for (const item of progressQuery.data?.episodes ?? []) {
      if (item.season === seasonNumber && airedEpisodes.has(item.episode)) {
        logs.set(item.episode, item.watchedAt);
      }
    }
    for (const pending of pendingLogs) {
      if (pending.userId !== viewerId || pending.season !== seasonNumber) continue;
      for (const number of pending.episodes) {
        if (!airedEpisodes.has(number)) continue;
        if (!pending.watchedAt) logs.delete(number);
        else if (!logs.has(number)) logs.set(number, pending.watchedAt);
      }
    }
    return logs;
  }, [airedEpisodes, pendingLogs, progressQuery.data?.episodes, seasonNumber, viewerId]);
  const [expandedSeason, setExpandedSeason] = useState<number | null>(null);
  const episodesExpanded =
    selectedSeason !== undefined && expandedSeason === selectedSeason.number;
  const episodesCollapsible = seasonEpisodes.length > EPISODE_PREVIEW_COUNT;
  const visibleEpisodes =
    episodesExpanded || !episodesCollapsible
      ? seasonEpisodes
      : seasonEpisodes.slice(0, EPISODE_PREVIEW_COUNT);
  const episodeBusy = pendingLogs.some((pending) => pending.userId === viewerId);
  const [episodeError, setEpisodeError] = useState('');
  const [titleSaving, setActionBusy] = useState(false);
  const actionBusy = titleSaving || episodeBusy;
  const [watchedPreview, setWatchedPreview] = useState<boolean | null>(null);
  const [actionError, setActionError] = useState('');
  const [reviewPrompt, setReviewPrompt] = useState(false);
  const reducedMotion = useReducedMotion();

  const manuallyWatched = watchedPreview ?? entry?.tvManuallyWatched ?? (entry?.status === 'watched');
  const titleStatus = isMovie && watchedPreview !== null
    ? (watchedPreview ? 'watched' : 'watchlist')
    : entry?.status;
  const canLogEpisodes = !titleSaving && (!user || progressQuery.data !== null);

  useRefreshOnFocus(() => {
    reviewsQuery.refresh();
    movieQuery.refresh();
    showQuery.refresh();
    progressQuery.refresh();
    void refreshIfStale();
  }, `${mediaType}:${movieId}`);

  function logEpisodes(watched: boolean, episode?: number) {
    if (!canLogEpisodes || seasonNumber === undefined) return;
    if (episode === undefined ? !airedEpisodes.size : !airedEpisodes.has(episode)) return;
    if (!viewerId) {
      router.push('/sign-in');
      return;
    }
    const pending = {
      userId: viewerId,
      season: seasonNumber,
      episodes: episode === undefined ? [...airedEpisodes] : [episode],
      watchedAt: watched ? new Date().toISOString() : null,
    };
    setEpisodeError('');
    setPendingLogs((logs) => [...logs, pending]);

    // Accept taps immediately, but save in tap order so a slow mark cannot
    // overwrite a later unmark, including across seasons.
    const session = authSessionVersion();
    const previous = episodeQueue.current?.session === session ? episodeQueue.current.done : undefined;
    const done = (async () => {
      await previous;
      try {
        if (authSessionVersion() !== session) return;
        const result = await api<EpisodeProgressUpdate | ShowProgress>('/api/tv/progress', {
          method: 'POST',
          body: { id: movieId, watched, episode, season: seasonNumber, response: 'episode-update' },
        });
        progressQuery.updateData((current) => 'entry' in result ? {
          ...current,
          episodes: [
            ...current.episodes.filter((log) => log.season !== seasonNumber
              || (episode !== undefined && log.episode !== episode)),
            ...result.episodes,
          ],
        } : result);
        if (watched && !previous) triggerHaptic('success');
      } catch (cause) {
        if (authSessionVersion() === session) {
          setEpisodeError(cause instanceof Error ? cause.message : 'Unable to update progress.');
          triggerHaptic('error');
        }
      } finally {
        setPendingLogs((logs) => logs.filter((log) => log !== pending));
        if (episodeQueue.current?.last === pending) episodeQueue.current = null;
      }
    })();
    episodeQueue.current = { session, done, last: pending };
  }

  function requireAuth() {
    if (!user) {
      router.push('/sign-in');
      return false;
    }
    return true;
  }

  async function onWatchlist() {
    if (!detail || actionBusy || !requireAuth()) return;
    setActionBusy(true);
    setActionError('');
    const result = await toggleWatchlist(detail);
    setActionBusy(false);
    if (result.ok) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else if (!result.needsAuth) {
      setActionError(result.error ?? 'Could not update your watchlist.');
      triggerHaptic('error');
    }
  }

  useEffect(() => {
    if (!reviewPrompt) return;
    const timer = setTimeout(() => setReviewPrompt(false), 7000);
    return () => clearTimeout(timer);
  }, [reviewPrompt]);

  async function onWatched() {
    if (!detail || actionBusy || actionsLoading || libraryUnavailable || !requireAuth()) return;
    const wasWatched = manuallyWatched;
    setActionBusy(true);
    setWatchedPreview(!wasWatched);
    setActionError('');
    const result = await toggleWatched(detail);
    setWatchedPreview(null);
    setActionBusy(false);
    if (!result.ok) {
      if (!result.needsAuth) {
        setActionError(result.error ?? 'Could not update watched status.');
        triggerHaptic('error');
      }
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (wasWatched) {
      setReviewPrompt(false);
    } else if (!myReview && !reviewUnavailable) {
      setReviewPrompt(true);
    }
  }

  async function onFavorite() {
    if (!detail || actionBusy || !requireAuth()) return;
    setActionBusy(true);
    setActionError('');
    const result = await toggleFavorite(detail);
    setActionBusy(false);
    if (result.ok) void Haptics.selectionAsync();
    else if (!result.needsAuth) {
      setActionError(result.error ?? 'Could not update your favourite.');
      triggerHaptic('error');
    }
  }

  function openReview() {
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
        verdict: myReview?.verdict ?? '',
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
        <View style={[styles.hero, { height: heroHeight }]}>
          <View style={[detailStyles.frame, styles.heroButtons, { paddingTop: insets.top + 8 }]}>
            <DetailBackButton fallback="/discover" />
          </View>
        </View>
        <View
          accessible
          accessibilityLabel={isMovie ? 'Loading film details' : 'Loading series details'}
          accessibilityState={{ busy: true }}
          style={[detailStyles.frame, styles.main]}>
          <View style={[styles.titleBlock, wide && styles.titleBlockWide, stackIdentity && styles.titleBlockStacked]}>
            <Skeleton
              width={wide ? 136 : 84}
              height={wide ? 204 : 126}
              radius={radius.lg}
            />
            <View style={[styles.loadingTitle, stackIdentity && styles.titleTextStacked]}>
              <Skeleton width={80} height={10} />
              <Skeleton width="85%" height={wide ? 46 : 30} />
              <Skeleton width="60%" height={12} />
            </View>
          </View>
          <View style={styles.actions}>
            <Skeleton width="30%" height={48} radius={radius.md} />
            <Skeleton width="30%" height={48} radius={radius.md} />
            <Skeleton width="30%" height={48} radius={radius.md} />
          </View>
          <Skeleton width="100%" height={78} radius={radius.lg} />
        </View>
      </View>
    );
  }

  const backdrop = backdropUrl(detail.backdropPath, wide ? 'w1280' : 'w780');
  const poster = posterUrl(detail.posterPath, 'w500');
  const streamingLink = detail.streamingLink;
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
  const communityReviewCount = community?.reviewCount ?? 0;
  const communityRating = community?.averageRating ?? 0;
  const originCountries = (detail.originCountry ?? [])
    .map((code) => countryName(code))
    .filter(Boolean)
    .join(', ');
  const productionCountries = detail.productionCountries ?? [];
  const episodeLength = detail.episodeRunTime?.length
    ? detail.episodeRunTime.map((minutes) => formatRuntime(minutes)).filter(Boolean).join(' · ')
    : null;
  const collectionArtwork = detail.collection
    ? posterUrl(detail.collection.backdropPath ?? detail.collection.posterPath, 'w342')
    : null;

  // Keep the hero/actions in the header; mount lower sections only as the
  // list window approaches them rather than mounting all artwork on entry.
  const detailSections: { key: string; visible: boolean; render: () => ReactNode }[] = [
    { key: 'collection', visible: Boolean(isMovie && detail.collection), render: () => isMovie && detail.collection ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Part of the collection</Text>
              <View style={styles.collectionCard}>
                {collectionArtwork ? (
                  <Image
                    source={{ uri: collectionArtwork }}
                    style={styles.collectionArt}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={200}
                    recyclingKey={`collection:${detail.id}:${detail.collection.id}`}
                  />
                ) : (
                  <View style={[styles.collectionArt, styles.collectionFallback]}>
                    <Ionicons name="albums-outline" size={18} color={colors.textFaint} />
                  </View>
                )}
                <View style={styles.collectionText}>
                  <Text style={styles.collectionName} numberOfLines={2}>
                    {detail.collection.name}
                  </Text>
                  <Text style={styles.collectionMeta}>Film collection</Text>
                </View>
                <Ionicons name="film-outline" size={15} color={colors.textFaint} />
              </View>
            </View>
          ) : null },
    { key: 'networks', visible: Boolean(!isMovie && detail.networks?.length), render: () => !isMovie && detail.networks?.length ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Network</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.networkRow}>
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
    { key: 'episodes', visible: Boolean(!isMovie), render: () => !isMovie ? (
            <View style={styles.section}>
              <Text style={detailStyles.eyebrow}>Viewing progress</Text>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Episodes</Text>
              {selectedSeason ? (
                <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.seasonRow}>
                {(detail.seasons ?? []).map((item) => {
                  const active = selectedSeason?.number === item.number;
                  return (
                    <PressScale
                      key={item.number}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={item.title}
                      haptic="selection"
                      onPress={() => setSeason(item.number)}
                      style={styles.seasonCard}>
                      <Animated.View
                        style={[styles.seasonPoster, seasonMotion.poster, active && styles.seasonPosterActive]}>
                        {item.posterPath || detail.posterPath ? (
                          <Image
                            source={posterUrl(item.posterPath ?? detail.posterPath, 'w185')}
                            style={StyleSheet.absoluteFill}
                            contentFit="cover"
                            transition={reducedMotion ? 0 : 150}
                            recyclingKey={`season:${detail.id}:${item.number}`}
                          />
                        ) : (
                          <Ionicons name="tv-outline" size={22} color={colors.textFaint} />
                        )}
                      </Animated.View>
                      <Text
                        style={[styles.seasonName, active && styles.seasonNameActive]}
                        numberOfLines={2}>
                        {item.title}
                      </Text>
                    </PressScale>
                  );
                })}
              </ScrollView>

              <View style={[detailStyles.panel, styles.seasonProgress]}>
                <View style={styles.seasonProgressCopy}>
                  <Text accessibilityRole="header" style={styles.seasonProgressTitle}>{selectedSeason.title}</Text>
                  <Text style={styles.episodeHint}>
                    {!airedEpisodes.size && (unreleased || episodesQuery.data)
                      ? 'No episodes have aired yet.'
                      : episodesQuery.isLoading
                        ? 'Loading episodes…'
                        : episodesQuery.error && !episodesQuery.data
                          ? 'Episode details unavailable.'
                          : !user
                            ? 'Sign in to track episodes.'
                            : progressQuery.isLoading
                              ? 'Loading watch progress…'
                              : progressQuery.error
                                ? 'Watch progress unavailable.'
                                : `${seasonLogs.size} of ${airedEpisodes.size} aired episodes watched`}
                  </Text>
                </View>
                {airedEpisodes.size > 0 ? (
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel="Mark aired episodes watched"
                    accessibilityState={{ disabled: !canLogEpisodes || airedEpisodes.size === seasonLogs.size }}
                    haptic="light"
                    disabled={!canLogEpisodes || airedEpisodes.size === seasonLogs.size}
                    onPress={() => logEpisodes(true)}
                    containerStyle={styles.episodeActionWrap}
                    style={styles.episodeAction}>
                    <Ionicons name="checkmark-done-outline" size={17} color={colors.gold} />
                    <Text style={styles.episodeActionText}>Mark aired episodes watched</Text>
                  </PressScale>
                ) : null}
              </View>

              {episodeError ? (
                <Text accessibilityLiveRegion="polite" style={styles.actionErrorText}>{episodeError}</Text>
              ) : null}
              {progressQuery.error ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading watch progress"
                  haptic="selection"
                  onPress={progressQuery.refresh}
                  style={styles.inlineAction}>
                  <Ionicons name="refresh-outline" size={16} color={colors.gold} />
                  <Text style={styles.episodeActionText}>Retry loading watch progress</Text>
                </PressScale>
              ) : null}
              {episodesQuery.isLoading ? (
                <View
                  accessible
                  accessibilityLabel="Loading episodes"
                  accessibilityState={{ busy: true }}
                  style={styles.episodeSkeletonList}>
                  {[0, 1].map((index) => (
                    <View key={index} style={styles.episodeSkeletonRow}>
                      <View style={styles.episodeSkeletonText}>
                        <Skeleton width="68%" height={12} />
                        <Skeleton width="34%" height={9} />
                      </View>
                      <Skeleton width={22} height={22} radius={11} />
                    </View>
                  ))}
                </View>
              ) : null}
              {episodesQuery.error && !episodesQuery.data ? (
                <View style={detailStyles.panel}>
                  <EmptyState
                    compact
                    icon="cloud-offline-outline"
                    title="Couldn’t load episodes"
                    body={episodesQuery.error}
                    actionLabel="Retry loading episodes"
                    onAction={episodesQuery.refresh}
                  />
                </View>
              ) : !episodesQuery.isLoading && !seasonEpisodes.length ? (
                <View style={detailStyles.panel}>
                  <EmptyState
                    compact
                    icon="tv-outline"
                    title="No episodes listed"
                    body="Episode details for this season aren’t available yet."
                  />
                </View>
              ) : null}
              {visibleEpisodes.length ? (
                <>
                  {user && airedEpisodes.size > 0 ? (
                    <Text style={styles.episodeHint}>
                      Select an aired episode to log it.
                    </Text>
                  ) : null}
                  <View style={[detailStyles.panel, styles.episodeList]}>
                    {visibleEpisodes.map((episode, index) => {
                      const watchedAt = seasonLogs.get(episode.number);
                      const waiting = !airedEpisodes.has(episode.number);
                      return (
                        <PressScale
                          key={episode.number}
                          accessibilityRole={waiting ? undefined : 'checkbox'}
                          accessibilityLabel={`Episode ${episode.number}: ${episode.title}${
                            waiting ? ', not aired yet' : watchedAt ? ', watched' : ''
                          }`}
                          accessibilityState={waiting ? undefined : {
                            checked: !!watchedAt, disabled: !canLogEpisodes,
                          }}
                          disabled={waiting || !canLogEpisodes}
                          haptic="selection"
                          onPress={waiting ? undefined : () => logEpisodes(!watchedAt, episode.number)}
                          style={[
                            styles.episodeRow,
                            index > 0 && styles.episodeDivider,
                          ]}>
                          <Text style={styles.episodeNumber}>{episode.number}</Text>
                          <View style={styles.episodeText}>
                            <Text style={styles.episodeTitle}>{episode.title}</Text>
                            <Text style={styles.episodeMeta}>
                              {watchedAt
                                ? `Watched ${formatDate(watchedAt.slice(0, 10))}`
                                : episode.airDate
                                  ? `${waiting ? 'Airs ' : ''}${formatDate(episode.airDate)}`
                                  : 'Air date to be announced'}
                            </Text>
                          </View>
                          <Ionicons
                            name={watchedAt ? 'checkmark-circle' : waiting ? 'time-outline' : 'ellipse-outline'}
                            size={22}
                            color={watchedAt ? colors.gold : colors.textSecondary}
                          />
                        </PressScale>
                      );
                    })}
                  </View>
                </>
              ) : null}
              {episodesCollapsible ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={
                    episodesExpanded
                      ? 'Show fewer episodes'
                      : `Show all ${seasonEpisodes.length} episodes`
                  }
                  accessibilityState={{ expanded: episodesExpanded }}
                  haptic="selection"
                  hitSlop={6}
                  onPress={() =>
                    setExpandedSeason((current) =>
                      current === selectedSeason?.number ? null : (selectedSeason?.number ?? null)
                    )
                  }
                  containerStyle={styles.episodeToggleWrap}
                  style={styles.episodeToggle}>
                  <Text style={styles.episodeToggleText}>
                    {episodesExpanded
                      ? 'Show fewer episodes'
                      : `Show all ${seasonEpisodes.length} episodes`}
                  </Text>
                  <Ionicons
                    name={episodesExpanded ? 'chevron-up' : 'chevron-down'}
                    size={15}
                    color={colors.gold}
                  />
                </PressScale>
              ) : null}
                </>
              ) : (
                <View style={detailStyles.panel}>
                  <EmptyState
                    compact
                    icon="tv-outline"
                    title="No seasons listed"
                    body="Season and episode details aren’t available for this series yet."
                  />
                </View>
              )}
            </View>
          ) : null },
    { key: 'providers', visible: Boolean(detail.providers.length || streamingLink), render: () => (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Where to watch</Text>
              <View style={[detailStyles.panel, styles.providerPanel]}>
              {detail.providers.length ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.providerRow}>
                {detail.providers.map((provider) => (
                  <View key={provider.id} style={styles.provider}>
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
                  </View>
                ))}
              </ScrollView>
              ) : null}
              {streamingLink ? (
                <PressScale
                  accessibilityRole="link"
                  accessibilityLabel="View watch options on TMDB"
                  haptic="selection"
                  onPress={() => void WebBrowser.openBrowserAsync(streamingLink)}
                  style={styles.providerLink}>
                  <Text style={styles.episodeActionText}>View watch options on TMDB</Text>
                  <Ionicons name="open-outline" size={16} color={colors.gold} />
                </PressScale>
              ) : null}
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
              <Fact label="Last aired" value={detail.lastAirDate ? formatDate(detail.lastAirDate) : 'Ongoing'} />
              <Fact label="Seasons" value={detail.numberOfSeasons ? String(detail.numberOfSeasons) : null} />
              <Fact label="Episodes" value={detail.numberOfEpisodes ? String(detail.numberOfEpisodes) : null} />
              <Fact label="Episode length" value={episodeLength} />
              <Fact label="In production" value={detail.inProduction ? 'Yes' : 'No'} />
            </>
          )}
          <Fact label="Origin" value={originCountries} />
        </View>
        {productionCountries.length ? (
          <View style={styles.countryRow}>
            {productionCountries.map((country) => (
              <View key={country.code} style={styles.countryChip}>
                <Text style={styles.countryText}>{country.name}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    ) },
    { key: 'cast', visible: Boolean(detail.cast.length), render: () => detail.cast.length ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Cast</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.castRow}>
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
                contentContainerStyle={styles.crewRow}>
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
                contentContainerStyle={styles.companyRow}>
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
            <CommunityPulse stats={community} />
            <ReviewsSection
              reviews={reviews}
              state={reviewsSectionState}
              loading={reviewsQuery.isLoading}
              error={reviewsQuery.error}
              onRetry={reviewsQuery.refresh}
              onWrite={openReview}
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
  ].filter((section) => section.visible);

  return (
    <View style={detailStyles.root}>
      <FlatList
        data={detailSections}
        keyExtractor={(section) => section.key}
        renderItem={({ item }) => <View style={[detailStyles.frame, styles.detailRow]}>{item.render()}</View>}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        windowSize={5}
        removeClippedSubviews={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 48 }}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={<>
        <View style={[styles.hero, { height: backdrop ? heroHeight : insets.top + (wide ? 190 : 144) }]}>
          {backdrop ? (
            <Image
              source={{ uri: backdrop }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              contentPosition="center"
              cachePolicy="memory-disk"
              recyclingKey={`backdrop:${mediaType}:${detail.id}:${backdrop}`}
              transition={reducedMotion ? 0 : 180}
            />
          ) : null}
          <LinearGradient
            colors={[colors.overlay, 'transparent', 'transparent', colors.ink]}
            locations={[0, 0.26, 0.42, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={[detailStyles.frame, styles.heroButtons, { paddingTop: insets.top + 8 }]}>
            <DetailBackButton />
            <View style={styles.heroRight}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Share"
                haptic="selection"
                onPress={() => void share()}
                style={detailStyles.iconButton}>
                <Ionicons name="share-outline" size={17} color={colors.text} />
              </PressScale>
              {actionsLoading ? (
                <View style={detailStyles.iconButton}>
                  <Skeleton width={17} height={14} />
                </View>
              ) : libraryUnavailable ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading your library"
                  onPress={() => void refreshLibrary()}
                  style={detailStyles.iconButton}>
                  <Ionicons name="refresh-outline" size={17} color={colors.text} />
                </PressScale>
              ) : (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={entry?.favorite ? 'Remove from favourites' : 'Add to favourites'}
                accessibilityState={{ selected: !!entry?.favorite, disabled: actionBusy }}
                haptic="selection"
                disabled={actionBusy}
                onPress={() => void onFavorite()}
                style={[detailStyles.iconButton, entry?.favorite && styles.glassButtonActive]}>
                <Animated.View
                  style={[
                    !reducedMotion && heartPop.heart,
                    entry?.favorite && !reducedMotion && styles.heartLiked,
                  ]}>
                  <Ionicons
                    name={entry?.favorite ? 'heart' : 'heart-outline'}
                    size={17}
                    color={entry?.favorite ? colors.crimson : colors.text}
                  />
                </Animated.View>
              </PressScale>
              )}
            </View>
          </View>
        </View>

        <View style={[detailStyles.frame, styles.main]}>
          <View style={[styles.titleBlock, wide && styles.titleBlockWide, stackIdentity && styles.titleBlockStacked]}>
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

            <View style={[styles.titleText, stackIdentity && styles.titleTextStacked]}>
              <Text style={detailStyles.eyebrow}>{isMovie ? 'Film' : 'TV series'}</Text>
              <Text accessibilityRole="header" style={[detailStyles.heading, styles.title, wide && styles.titleWide]}>
                {detail.title}
              </Text>
              {year !== '—' || metaRuntime || detail.voteCount > 0 ? (
                <View style={styles.metaRow}>
                  {year !== '—' || metaRuntime ? (
                    <Text style={styles.meta}>
                      {[year !== '—' ? year : null, metaRuntime].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null}
                  {detail.voteCount > 0 ? (
                    <View style={styles.scoreRow}>
                      <Ionicons name="star" size={12} color={colors.gold} />
                      <Text style={styles.score}>TMDB {detail.voteAverage.toFixed(1)}</Text>
                      <Text style={styles.votes}>({compactNumber(detail.voteCount)})</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              {genres ? <Text style={styles.genres}>{genres}</Text> : null}
            </View>
          </View>

          <View style={[styles.actions, styles.titleActions]}>
            {detail.trailerKey ? (
              <ActionButton icon="play-outline" label="Watch trailer" primary onPress={openTrailer} />
            ) : null}
            <ActionButton
              icon={libraryUnavailable ? 'refresh-outline' : titleStatus === 'watchlist' ? 'bookmark' : 'bookmark-outline'}
              label={libraryUnavailable ? 'Retry library' : 'Watchlist'}
              active={!libraryUnavailable && titleStatus === 'watchlist'}
              disabled={!libraryUnavailable && (titleStatus === 'watched' || actionBusy)}
              pending={actionsLoading}
              onPress={() => void (libraryUnavailable ? refreshLibrary() : onWatchlist())}
            />
            {unreleased ? (
              scheduledRelease.kind === 'upcoming' ? (
                <ActionButton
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
                  icon={!libraryUnavailable && manuallyWatched ? 'checkmark-circle' : 'checkmark-circle-outline'}
                  label={isMovie ? 'Watched' : 'Whole show'}
                  active={!libraryUnavailable && manuallyWatched}
                  disabled={actionBusy || libraryUnavailable}
                  pending={actionsLoading}
                  onPress={() => void onWatched()}
                />
                <ActionButton
                  icon={reviewUnavailable ? 'refresh-outline' : myReview ? 'document-text' : 'create-outline'}
                  label={reviewUnavailable ? 'Retry reviews' : myReview ? 'Edit review' : 'Review'}
                  active={!!myReview}
                  pending={actionsLoading}
                  onPress={reviewUnavailable ? reviewsQuery.refresh : openReview}
                />
              </>
            )}
          </View>
          {actionError ? (
            <Text accessibilityLiveRegion="polite" style={styles.actionErrorText}>{actionError}</Text>
          ) : null}

          {release.kind === 'upcoming' ? (
            <View style={styles.releaseBanner}>
              <Ionicons name="calendar-outline" size={14} color={colors.gold} />
              <Text style={styles.releaseBannerText}>
                Scheduled release in {release.days} {release.days === 1 ? 'day' : 'days'}
              </Text>
            </View>
          ) : release.kind === 'new' ? (
            <View style={styles.releaseBanner}>
              <Ionicons name="sparkles" size={14} color={colors.gold} />
              <Text style={styles.releaseBannerText}>New release</Text>
            </View>
          ) : !detail.releaseDate && ['Planned', 'In Production', 'Post Production'].includes(detail.status) ? (
            <View style={styles.releaseBanner}>
              <Text style={styles.releaseBannerText}>Announced · Release date to be confirmed</Text>
            </View>
          ) : null}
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
                      <Text style={[styles.reminderText, active && styles.reminderTextActive]}>
                        {option.label}
                      </Text>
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

          <View style={[styles.storyLayout, wide && styles.storyLayoutWide]}>
            <View style={[styles.section, wide && styles.story]}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Story</Text>
              {detail.tagline ? <Text style={styles.tagline}>“{detail.tagline}”</Text> : null}
              <Text style={detailStyles.body}>{detail.overview || 'No synopsis available yet.'}</Text>
              {!isMovie && creators.length ? (
                <CreditLinks prefix="Created by" people={creators} />
              ) : directors.length ? (
                <CreditLinks prefix="Directed by" people={directors} />
              ) : null}
            </View>
            <View style={[detailStyles.panel, styles.communityCard, wide && styles.communityCardWide]}>
              <View style={styles.communityLeft}>
                <Text style={styles.communityLabel}>Community</Text>
                <View style={styles.communityScoreRow}>
                  <Text style={styles.communityScore}>
                    {communityCount ? communityRating.toFixed(1) : '—'}
                  </Text>
                  {communityCount ? <Text style={styles.communityOutOf}>/10</Text> : null}
                </View>
              </View>
              <View style={styles.communityRight}>
                {communityCount ? <StarRating value={communityRating} size={14} /> : null}
                <Text style={styles.communityMeta}>
                  {communityCount
                    ? `${communityCount} ${communityCount === 1 ? 'rating' : 'ratings'} · ${communityReviewCount} ${communityReviewCount === 1 ? 'review' : 'reviews'}`
                    : 'No ratings yet'}
                </Text>
              </View>
            </View>
          </View>

        </View>
        </>}
      />

      {reviewPrompt ? (
        <Animated.View
          entering={reducedMotion ? undefined : TOAST_ENTER}
          exiting={reducedMotion ? undefined : TOAST_EXIT}
          style={[styles.reviewToastWrap, { bottom: Math.max(insets.bottom, 16) }]}>
          <GlassSurface
            glassEffectStyle="regular"
            tintColor="rgba(18,18,23,0.55)"
            fallbackTint="rgba(18,18,23,0.94)"
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            style={styles.reviewToast}>
            <View style={styles.reviewToastIcon}>
              <Ionicons name="sparkles" size={16} color={colors.gold} />
            </View>
            <View style={styles.reviewToastText}>
              <Text style={styles.reviewToastTitle}>Marked as watched</Text>
              <Text style={styles.reviewToastBody}>Would you like to review it?</Text>
            </View>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Write a review"
              haptic="selection"
              hitSlop={4}
              onPress={() => {
                setReviewPrompt(false);
                openReview();
              }}
              style={styles.reviewToastAction}>
              <Text style={styles.reviewToastActionText}>Review</Text>
            </PressScale>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              onPress={() => setReviewPrompt(false)}
              style={styles.inlineAction}>
              <Ionicons name="close" size={17} color={colors.textFaint} />
            </PressScale>
          </GlassSurface>
        </Animated.View>
      ) : null}
    </View>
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
  primary,
  disabled,
  pending,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  primary?: boolean;
  disabled?: boolean;
  pending?: boolean;
  onPress: () => void;
}) {
  if (pending) {
    return (
      <View style={styles.actionButtonWrap} accessibilityLabel={`Loading ${label.toLowerCase()}`}>
        <View style={styles.actionButton}>
          <Skeleton width={17} height={14} />
          <Skeleton width={50} height={12} />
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
      containerStyle={styles.actionButtonWrap}
      style={[
        styles.actionButton,
        active && styles.actionButtonActive,
        primary && styles.actionButtonPrimary,
        disabled && styles.actionButtonDisabled,
      ]}>
      <Ionicons name={icon} size={17} color={primary ? colors.ink : active ? colors.gold : colors.text} />
      <Text style={[styles.actionLabel, active && styles.actionLabelActive, primary && styles.actionLabelPrimary]}>{label}</Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  detailRow: { marginTop: 32 },
  hero: { backgroundColor: colors.panel, overflow: 'hidden' },
  heroButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heroRight: { flexDirection: 'row', gap: 8 },
  loadingTitle: { flex: 1, gap: 10, paddingTop: 56 },
  glassButtonActive: {
    backgroundColor: 'rgba(228,87,61,0.14)',
    borderColor: 'rgba(228,87,61,0.45)',
  },
  heartLiked: {
    transform: [{ scale: 1.18 }],
  },
  main: { marginTop: -50, gap: 24 },
  titleBlock: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'flex-start',
  },
  titleBlockWide: { gap: 28 },
  titleBlockStacked: { flexDirection: 'column', alignItems: 'stretch' },
  posterWrap: {
    width: 84,
    height: 126,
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
  posterWrapWide: { width: 136, height: 204 },
  poster: { width: '100%', height: '100%' },
  posterFallback: { alignItems: 'center', justifyContent: 'center' },
  titleText: { flex: 1, gap: 5, minWidth: 0, paddingTop: 44 },
  titleTextStacked: { flex: 0, paddingTop: 0 },
  title: { fontSize: 40, lineHeight: 42 },
  titleWide: { fontSize: 62, lineHeight: 64 },
  genres: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 4,
    flexWrap: 'wrap',
  },
  meta: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 18,
  },
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  score: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  votes: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
  },
  director: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
  },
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
  tagline: {
    color: colors.textSecondary,
    fontFamily: fonts.displayItalic,
    fontSize: 23,
    lineHeight: 27,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  titleActions: { paddingBottom: 20, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  actionButtonWrap: { flexGrow: 1, flexBasis: 126, maxWidth: '100%' },
  actionButton: {
    flexGrow: 1,
    flexDirection: 'row',
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  actionButtonActive: { backgroundColor: colors.goldTint, borderColor: colors.goldBorder },
  actionButtonPrimary: { backgroundColor: colors.gold, borderColor: colors.gold },
  actionLabel: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    flexShrink: 1,
    textAlign: 'center',
  },
  actionLabelActive: { color: colors.gold },
  actionLabelPrimary: { color: colors.ink, fontFamily: fonts.bold },
  actionButtonDisabled: { opacity: 0.5 },
  section: { gap: 12 },
  storyLayout: { gap: 20 },
  storyLayoutWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 32 },
  story: { flex: 1, minWidth: 0 },
  factGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  fact: {
    flexBasis: 132,
    flexGrow: 1,
    gap: 4,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  factLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  factValue: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    lineHeight: 16,
  },
  countryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  countryChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  countryText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10,
  },
  collectionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  collectionArt: {
    width: 64,
    height: 64,
    borderRadius: radius.sm,
    backgroundColor: colors.panelRaised,
  },
  collectionFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  collectionText: {
    flex: 1,
    gap: 3,
  },
  collectionName: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 17,
  },
  collectionMeta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10,
  },
  networkRow: { gap: 12, paddingRight: 20 },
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
    fontSize: 9,
    textAlign: 'center',
    lineHeight: 12,
  },
  episodeCallout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  episodeCalloutBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: colors.goldTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  episodeCalloutBadgeText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 0.2,
  },
  episodeCalloutBody: { flex: 1, minWidth: 0, gap: 3 },
  episodeCalloutTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
  },
  episodeCalloutDate: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10,
  },
  releaseBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.goldWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  releaseBannerText: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    flexShrink: 1,
  },
  reminderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  reminderChip: {
    minHeight: touchTarget,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  reminderChipActive: { backgroundColor: colors.goldTint, borderColor: colors.goldBorder },
  reminderText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  reminderTextActive: { color: colors.gold, fontFamily: fonts.semibold },
  reminderHint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  communityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 16,
  },
  communityCardWide: { width: 244 },
  communityLeft: { gap: 3, flexShrink: 1 },
  communityLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11,
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  communityScoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
  communityScore: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 36,
    lineHeight: 38,
  },
  communityOutOf: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  communityRight: { alignItems: 'flex-end', gap: 5, flexShrink: 1 },
  communityMeta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: 'right',
  },
  providerPanel: { gap: 12, padding: 14 },
  providerRow: { gap: 14 },
  provider: { width: 76, gap: 8, alignItems: 'center' },
  providerLink: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: touchTarget,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.panelRaised,
    borderRadius: radius.md,
  },
  providerLogo: {
    width: 50,
    height: 50,
    borderRadius: 14,
    backgroundColor: colors.panel,
  },
  providerFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  providerName: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: 'center',
  },
  castRow: { gap: 16 },
  castCard: { width: 90, gap: 6, alignItems: 'center' },
  castImage: {
    width: 82,
    height: 104,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
  },
  castFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  castName: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 17,
  },
  castRole: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    textAlign: 'center',
  },
  personLink: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  crewRow: { gap: 14 },
  crewCard: { width: 88, gap: 6, alignItems: 'center' },
  crewImage: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.panel,
  },
  crewName: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 17,
  },
  crewRole: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    textAlign: 'center',
  },
  companyRow: { gap: 12, paddingRight: 20 },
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
    fontSize: 10,
    lineHeight: 13,
  },
  communitySection: { gap: 24 },
  reviewToastWrap: {
    position: 'absolute',
    alignSelf: 'center',
    width: '92%',
    maxWidth: 460,
  },
  reviewToast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.35)',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  reviewToastIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.12)',
  },
  reviewToastText: { flex: 1, gap: 2 },
  reviewToastTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  reviewToastBody: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  reviewToastAction: {
    paddingHorizontal: 12,
    minHeight: touchTarget,
    borderRadius: radius.md,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewToastActionText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 10.5,
  },
  similarWrap: { marginHorizontal: -20 },
  seasonRow: { gap: 12 },
  seasonCard: { width: 88, gap: 6 },
  seasonPoster: {
    height: 126,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.panel,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seasonPosterActive: { borderColor: colors.gold },
  seasonName: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
  },
  seasonNameActive: { color: colors.gold },
  seasonProgress: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  seasonProgressCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 150, gap: 3 },
  seasonProgressTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 23, lineHeight: 26 },
  episodeActionWrap: { maxWidth: '100%' },
  episodeAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: touchTarget,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
    backgroundColor: colors.goldTint,
  },
  episodeActionText: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 12.5, flexShrink: 1 },
  episodeHint: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 12, lineHeight: 18 },
  inlineAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minWidth: touchTarget,
    minHeight: touchTarget,
    paddingHorizontal: 8,
  },
  actionErrorText: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  episodeList: { overflow: 'hidden' },
  episodeToggleWrap: { alignSelf: 'center' },
  episodeToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: touchTarget,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  episodeToggleText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  episodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  episodeDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  episodeNumber: { minWidth: 20, color: colors.textFaint, fontFamily: fonts.medium, fontSize: 12, fontVariant: ['tabular-nums'] },
  episodeText: { flex: 1, minWidth: 0, gap: 3 },
  episodeTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 },
  episodeMeta: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 11.5, lineHeight: 16 },
  episodeSkeletonList: { gap: 8 },
  episodeSkeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 11,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  episodeSkeletonText: { flex: 1, gap: 5 },
});
