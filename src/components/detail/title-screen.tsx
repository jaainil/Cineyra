import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { router, useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  Extrapolation,
  Keyframe,
  css,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { GlassSurface } from '@/components/ui/glass-surface';
import { MovieRail } from '@/components/ui/movie-rail';
import { PressScale, triggerHaptic } from '@/components/ui/press-scale';
import { RatingBar, StarRating } from '@/components/ui/rating';
import { Reveal } from '@/components/ui/reveal';
import { ReviewCard } from '@/components/ui/review-card';
import { SectionHeader } from '@/components/ui/section-header';
import { Skeleton } from '@/components/ui/skeleton';
import { TmdbAttribution } from '@/components/ui/tmdb-attribution';
import { VibeChart } from '@/components/ui/vibe-chart';
import { VerdictChart } from '@/components/ui/verdict-chart';
import { CSS_EASE_OUT, DURATION, EASE_OUT } from '@/constants/motion';
import { colors, fonts, backdropUrl, posterUrl, radius } from '@/constants/tokens';
import { api } from '@/lib/api';
import { useApi } from '@/hooks/use-api';
import { REMINDER_OPTIONS, useReleaseReminder } from '@/lib/release-reminder';
import { useAuth } from '@/lib/auth-context';
import { compactNumber, countryName, formatDate, formatRuntime, formatUsd, releaseYear } from '@/lib/format';
import { useLibrary } from '@/lib/library-context';
import { offlineDetail } from '@/lib/offline';
import { getReleaseStatus } from '@/lib/release';
import type {
  CastMember, CollectionInfo, CommunityStats, CrewMember, Genre, MediaKind, MovieDetail, MovieSummary,
  ProductionCompany, ProductionCountry, Review, WatchProvider,
} from '@/types/movie';
import type { Episode, EpisodeInfo, Network, ShowDetail, ShowProgress } from '@/types/tv';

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
  const { user } = useAuth();
  const { getEntryFor, toggleWatchlist, toggleWatched, toggleFavorite, rate, refresh } = useLibrary();
  const isMovie = mediaType === 'movie';

  const movieQuery = useApi<MovieDetail>(
    isMovie && Number.isFinite(movieId) ? `/api/movies/${movieId}` : null
  );
  const showQuery = useApi<ShowDetail>(
    !isMovie && Number.isFinite(movieId) ? `/api/tv/${movieId}` : null
  );
  const reviewsQuery = useApi<{ reviews: Review[] }>(
    Number.isFinite(movieId) ? `/api/reviews?movieId=${movieId}&mediaType=${mediaType}` : null
  );
  const progressQuery = useApi<ShowProgress>(!isMovie && user ? '/api/tv/progress' : null);
  const [season, setSeason] = useState<number | undefined>(initialSeason);
  const [hiddenReviews, setHiddenReviews] = useState<Set<number>>(new Set());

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
  const releaseReminder = useReleaseReminder(mediaType, movieId, !!user);
  const selectedSeason =
    detail?.seasons?.find((item) => item.number === season) ??
    detail?.seasons?.find((item) => item.number > 0) ??
    detail?.seasons?.[0];
  const episodesQuery = useApi<{ episodes: Episode[] }>(
    !isMovie && Number.isFinite(movieId) && selectedSeason
      ? `/api/tv/${movieId}?season=${selectedSeason.number}`
      : null
  );
  const seasonEpisodes = episodesQuery.data?.episodes ?? [];
  const loggedEpisodes =
    progressQuery.data?.episodes.filter((item) => item.showId === movieId) ?? [];
  const [expandedSeason, setExpandedSeason] = useState<number | null>(null);
  const episodesExpanded =
    selectedSeason !== undefined && expandedSeason === selectedSeason.number;
  const episodesCollapsible = seasonEpisodes.length > EPISODE_PREVIEW_COUNT;
  const visibleEpisodes =
    episodesExpanded || !episodesCollapsible
      ? seasonEpisodes
      : seasonEpisodes.slice(0, EPISODE_PREVIEW_COUNT);
  const [watchDate, setWatchDate] = useState('');
  const [episodeBusy, setEpisodeBusy] = useState(false);
  const [episodeError, setEpisodeError] = useState('');
  const [optimisticRating, setOptimisticRating] = useState<number | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [reviewPrompt, setReviewPrompt] = useState(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrollY = useSharedValue(0);
  const reducedMotion = useReducedMotion();
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.set(event.contentOffset.y);
  });

  const shownRating =
    optimisticRating !== undefined ? optimisticRating : (entry?.rating ?? null);
  const manuallyWatched = entry?.tvManuallyWatched ?? (entry?.status === 'watched');

  useFocusEffect(
    useCallback(() => {
      reviewsQuery.refresh();
      movieQuery.refresh();
      showQuery.refresh();
      progressQuery.refresh();
      void refresh();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [movieId, mediaType])
  );

  async function logEpisodes(watched: boolean, episode?: number, wholeSeason = false) {
    if (!user) {
      router.push('/sign-in');
      return;
    }
    setEpisodeError('');
    setEpisodeBusy(true);
    try {
      progressQuery.setData(await api<ShowProgress>('/api/tv/progress', {
        method: 'POST',
        body: {
          id: movieId,
          watched,
          episode,
          season: episode || wholeSeason ? selectedSeason?.number : undefined,
          watchedOn: watched && (episode || wholeSeason) ? watchDate.trim() || undefined : undefined,
        },
      }));
      void refresh();
      if (watched) triggerHaptic('success');
    } catch (cause) {
      setEpisodeError(cause instanceof Error ? cause.message : 'Unable to update progress.');
      triggerHaptic('error');
    } finally {
      setEpisodeBusy(false);
    }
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
    if (!detail || actionBusy || !requireAuth()) return;
    const wasWatched = manuallyWatched;
    setActionBusy(true);
    setActionError('');
    const result = await toggleWatched(detail);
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
    } else if (!myReview) {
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

  async function onRate(value: number) {
    if (!detail || !requireAuth()) return;
    setOptimisticRating(value);
    setBusy(true);
    const result = await rate(detail, value);
    setBusy(false);
    if (!result.ok) {
      setOptimisticRating(undefined);
      setActionError(result.error ?? 'Could not save your rating.');
      triggerHaptic('error');
    } else {
      setOptimisticRating(undefined);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }

  function openReview() {
    if (!detail || !requireAuth()) return;
    router.push({
      pathname: '/write-review',
      params: {
        mediaType,
        movieId: String(detail.id),
        title: detail.title,
        posterPath: detail.posterPath ?? '',
        releaseDate: detail.releaseDate ?? '',
        rating: String(myReview?.rating ?? shownRating ?? 0),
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
      await Share.share({
        message: `${detail.title} (${releaseYear(detail.releaseDate)}) — tracked on Cineyra. https://www.themoviedb.org/${mediaType}/${detail.id}`,
      });
    } catch {
      // Sharing was dismissed.
    }
  }

  if (!detail) {
    const loading = isMovie ? movieQuery.isLoading : showQuery.isLoading;
    const loadError = isMovie ? movieQuery.error : showQuery.error;
    const retry = isMovie ? movieQuery.refresh : showQuery.refresh;
    const goBack = () => (router.canGoBack() ? router.back() : router.replace('/discover'));
    return (
      <View
        accessible={loading}
        accessibilityLabel={
          loading ? (isMovie ? 'Loading film details' : 'Loading series details') : undefined
        }
        style={styles.loadingRoot}>
        {loading ? (
          <>
            <View style={styles.loadingHero}>
              <View style={[styles.loadingPill, { marginTop: insets.top + 12 }]}>
                <Skeleton width={38} height={38} radius={19} />
                <Skeleton width={38} height={38} radius={19} />
              </View>
              <Skeleton width={96} height={144} radius={10} style={styles.loadingPoster} />
            </View>
            <View style={styles.loadingBody}>
              <Skeleton width={110} height={10} />
              <Skeleton width="86%" height={22} radius={6} />
              <Skeleton width="56%" height={11} />
              <View style={styles.loadingActions}>
                <Skeleton width="31%" height={42} radius={21} />
                <Skeleton width="31%" height={42} radius={21} />
                <Skeleton width="31%" height={42} radius={21} />
              </View>
              <Skeleton width="100%" height={78} radius={14} />
              <Skeleton width="100%" height={64} radius={14} />
            </View>
          </>
        ) : (
          <View style={styles.loadingCenter}>
            {loadError ? (
              <EmptyState
                icon="cloud-offline-outline"
                title={isMovie ? 'Couldn’t load this film' : 'Couldn’t load this series'}
                body={loadError}
                actionLabel="Retry"
                onAction={retry}
              />
            ) : (
              <EmptyState
                icon="alert-circle-outline"
                title={isMovie ? 'Film not found' : 'Series not found'}
                body="This title may have moved, or the connection is down."
                actionLabel="Go back"
                onAction={goBack}
              />
            )}
          </View>
        )}
      </View>
    );
  }

  const backdrop = detail.backdropPath
    ? backdropUrl(detail.backdropPath, 'w1280')
    : posterUrl(detail.posterPath, 'w780');
  const poster = posterUrl(detail.posterPath, 'w500');
  const runtime = formatRuntime(detail.runtime);
  const directors = detail.crew.filter((person) => person.job === 'Director');
  const creators = detail.creators ?? [];
  const keyCrew = detail.crew;
  const noun = isMovie ? 'film' : 'series';
  const metaRuntime = isMovie
    ? runtime
    : detail.numberOfSeasons
      ? `${detail.numberOfSeasons} ${detail.numberOfSeasons === 1 ? 'season' : 'seasons'}`
      : null;
  const release = getReleaseStatus(detail.releaseDate);
  const community = detail.community;
  const communityCount = community?.ratingCount ?? 0;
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

  return (
    <View style={styles.root}>
      <Animated.ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          {backdrop ? (
            <DetailBackdrop
              uri={backdrop}
              recyclingKey={`backdrop:${detail.id}`}
              scrollY={scrollY}
            />
          ) : null}
          <LinearGradient
            colors={['rgba(8,8,11,0.2)', 'rgba(8,8,11,0.45)', colors.ink]}
            locations={[0, 0.55, 1]}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(8,8,11,0.8)', 'transparent']}
            style={styles.topFade}
          />

          {detail.trailerKey ? (
            <View pointerEvents="box-none" style={styles.playWrap}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Watch trailer"
                onPress={openTrailer}
                style={styles.playButton}>
                <Ionicons name="play" size={22} color={colors.ink} style={styles.playIcon} />
              </PressScale>
            </View>
          ) : null}

          <View style={[styles.heroButtons, { paddingTop: insets.top + 6 }]}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Go back"
                haptic="selection"
                hitSlop={4}
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
                style={styles.glassButton}>
              <Ionicons name="arrow-back" size={18} color={colors.text} />
            </PressScale>
            <View style={styles.heroRight}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Share"
                haptic="selection"
                hitSlop={4}
                onPress={() => void share()}
                style={styles.glassButton}>
                <Ionicons name="share-outline" size={17} color={colors.text} />
              </PressScale>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={entry?.favorite ? 'Remove from favourites' : 'Add to favourites'}
                accessibilityState={{ selected: !!entry?.favorite }}
                haptic="selection"
                hitSlop={4}
                onPress={() => void onFavorite()}
                style={[styles.glassButton, entry?.favorite && styles.glassButtonActive]}>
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
            </View>
          </View>
        </View>

        <Reveal style={styles.main}>
          <View style={styles.titleBlock}>
            <View style={styles.posterWrap}>
              {poster ? (
                <Image
                  source={{ uri: poster }}
                  style={styles.poster}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  recyclingKey={`poster:${detail.id}`}
                  transition={200}
                />
              ) : (
                <View style={[styles.poster, styles.posterFallback]}>
                  <Ionicons name={isMovie ? 'film-outline' : 'tv-outline'} size={26} color={colors.textFaint} />
                </View>
              )}
            </View>

            <View style={styles.titleText}>
              <View style={styles.genreRow}>
                {detail.genres.slice(0, 2).map((genre) => (
                  <View key={genre.id} style={styles.genrePill}>
                    <Text style={styles.genreText}>{genre.name}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.title}>{detail.title}</Text>
              <View style={styles.metaRow}>
                <Text style={styles.meta}>{releaseYear(detail.releaseDate)}</Text>
                {metaRuntime ? (
                  <>
                    <View style={styles.dot} />
                    <Text style={styles.meta}>{metaRuntime}</Text>
                  </>
                ) : null}
                <View style={styles.dot} />
                <View style={styles.scoreRow}>
                  <Ionicons name="star" size={11} color={colors.gold} />
                  <Text style={styles.score}>{detail.voteAverage.toFixed(1)}</Text>
                  <Text style={styles.votes}>({compactNumber(detail.voteCount)})</Text>
                </View>
              </View>
              {!isMovie && creators.length ? (
                <CreditLinks prefix="Created by" people={creators} />
              ) : directors.length ? (
                <CreditLinks prefix="Directed by" people={directors} />
              ) : null}
            </View>
          </View>

          {detail.tagline ? <Text style={styles.tagline}>“{detail.tagline}”</Text> : null}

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
          {isMovie && entry?.ticket && entry.status === 'watched' ? (
            <View style={styles.section}>
              <Text style={styles.sectionEyebrow}>YOUR SCREENING</Text>
              <Text style={styles.overview}>
                {[entry.ticket.cinema, entry.ticket.location, entry.ticket.date, entry.ticket.time,
                  entry.ticket.screen && `Screen ${entry.ticket.screen}`, entry.ticket.seats && `Seats ${entry.ticket.seats}`
                ].filter(Boolean).join(' · ') || 'Logged from your ticket.'}
              </Text>
            </View>
          ) : null}

          {user && release.kind === 'upcoming' ? (
            <View style={styles.section}>
              <Text style={styles.sectionEyebrow}>RELEASE REMINDER</Text>
              <View style={styles.reminderRow}>
                {REMINDER_OPTIONS.map((option) => {
                  const active = releaseReminder.reminder?.leadDays === option.days;
                  return (
                    <PressScale
                      key={option.days}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active, disabled: releaseReminder.busy }}
                      disabled={releaseReminder.busy}
                      haptic="selection"
                      onPress={() => void releaseReminder.setLeadDays(option.days)}
                      style={[styles.reminderChip, active && styles.reminderChipActive]}>
                      <Text style={[styles.reminderText, active && styles.reminderTextActive]}>
                        {option.label}
                      </Text>
                    </PressScale>
                  );
                })}
              </View>
              <Text style={styles.reminderHint}>
                {releaseReminder.error || (releaseReminder.reminder
                  ? 'Tap the selected option again to remove this reminder.'
                  : 'Get an in-app alert, and a device alert in the native app.')}
              </Text>
            </View>
          ) : null}

          {actionError ? (
            <Text accessibilityLiveRegion="polite" style={styles.actionErrorText}>
              {actionError}
            </Text>
          ) : null}
          <View style={styles.actions}>
            <ActionButton
              icon={entry?.status === 'watchlist' ? 'bookmark' : 'bookmark-outline'}
              label="Watchlist"
              active={entry?.status === 'watchlist'}
              disabled={entry?.status === 'watched' || actionBusy}
              onPress={() => void onWatchlist()}
            />
            <ActionButton
              icon={manuallyWatched ? 'checkmark-circle' : 'checkmark-circle-outline'}
              label={isMovie ? 'Watched' : 'Whole show'}
              active={manuallyWatched}
              disabled={actionBusy}
              onPress={() => void onWatched()}
            />
            <ActionButton icon="create-outline" label="Review" onPress={openReview} />
          </View>

          <View style={styles.communityCard}>
            <View style={styles.communityLeft}>
              <Text style={styles.sectionEyebrow}>CINEYRA COMMUNITY</Text>
              <View style={styles.communityScoreRow}>
                <Text style={styles.communityScore}>
                  {communityCount ? communityRating.toFixed(1) : '—'}
                </Text>
                <Text style={styles.communityOutOf}>/10</Text>
              </View>
            </View>
            <View style={styles.communityRight}>
              <StarRating value={communityRating} size={14} />
              <Text style={styles.communityMeta}>
                {communityCount
                  ? `${communityCount} ${communityCount === 1 ? 'rating' : 'ratings'} · ${community?.reviewCount ?? 0} reviews`
                  : 'No ratings yet — be the first'}
              </Text>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionEyebrow}>THE STORY</Text>
            <Text style={styles.overview}>{detail.overview || 'No synopsis available yet.'}</Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionEyebrow}>{isMovie ? 'AT A GLANCE' : 'SERIES FACTS'}</Text>
            <View style={styles.factGrid}>
              <Fact label="Status" value={detail.status} />
              {isMovie ? (
                <>
                  <Fact label="Release date" value={formatDate(detail.releaseDate)} />
                  <Fact label="Runtime" value={runtime} />
                  <Fact
                    label="Popularity"
                    value={detail.popularity ? compactNumber(detail.popularity) : null}
                  />
                  <Fact label="Budget" value={formatUsd(detail.budget)} />
                  <Fact label="Box office" value={formatUsd(detail.revenue)} />
                </>
              ) : (
                <>
                  <Fact label="First aired" value={formatDate(detail.firstAirDate)} />
                  <Fact
                    label="Last aired"
                    value={detail.lastAirDate ? formatDate(detail.lastAirDate) : 'Ongoing'}
                  />
                  <Fact
                    label="Seasons"
                    value={detail.numberOfSeasons ? String(detail.numberOfSeasons) : null}
                  />
                  <Fact
                    label="Episodes"
                    value={detail.numberOfEpisodes ? String(detail.numberOfEpisodes) : null}
                  />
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

          {isMovie && detail.collection ? (
            <View style={styles.section}>
              <Text style={styles.sectionEyebrow}>PART OF THE COLLECTION</Text>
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
          ) : null}

          {!isMovie && detail.networks?.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionEyebrow}>NETWORK</Text>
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
          ) : null}

          {!isMovie && (detail.lastEpisodeToAir || detail.nextEpisodeToAir) ? (
            <View style={styles.section}>
              <Text style={styles.sectionEyebrow}>EPISODE TRACKER</Text>
              {detail.nextEpisodeToAir ? (
                <EpisodeCallout label="NEXT EPISODE" episode={detail.nextEpisodeToAir} />
              ) : null}
              {detail.lastEpisodeToAir ? (
                <EpisodeCallout label="LAST AIRED" episode={detail.lastEpisodeToAir} />
              ) : null}
            </View>
          ) : null}

          {!isMovie ? (
            <View style={styles.section}>
              <Text style={styles.sectionEyebrow}>EPISODES</Text>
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
                        <Image
                          source={posterUrl(item.posterPath ?? detail.posterPath, 'w185')}
                          style={StyleSheet.absoluteFill}
                          contentFit="cover"
                          transition={200}
                          recyclingKey={`season:${detail.id}:${item.number}`}
                        />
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

              {selectedSeason ? (
                <Text style={styles.overview}>
                  {loggedEpisodes.filter((item) => item.season === selectedSeason.number).length} of{' '}
                  {selectedSeason.count} episodes watched
                </Text>
              ) : null}

              <TextInput
                accessibilityLabel="Watch date"
                value={watchDate}
                onChangeText={setWatchDate}
                placeholder="Watch date · YYYY-MM-DD (optional)"
                placeholderTextColor={colors.textFaint}
                selectionColor={colors.gold}
                style={styles.episodeInput}
                maxLength={10}
                autoCorrect={false}
                returnKeyType="done"
                clearButtonMode="while-editing"
              />
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Mark aired episodes watched"
                accessibilityState={{ busy: episodeBusy, disabled: episodeBusy || !selectedSeason }}
                haptic="light"
                disabled={episodeBusy || !selectedSeason}
                onPress={() => void logEpisodes(true, undefined, true)}
                style={[styles.episodeAction, (episodeBusy || !selectedSeason) && styles.actionButtonDisabled]}>
                {episodeBusy ? <ActivityIndicator size="small" color={colors.gold} /> : null}
                <Text style={styles.episodeActionText}>
                  {episodeBusy ? 'Saving…' : 'Mark aired episodes watched'}
                </Text>
              </PressScale>
              <Text style={styles.episodeHint}>
                Tap an episode below. Leave the date blank to log today.
              </Text>

              {(episodeError || progressQuery.error) ? (
                <Text accessibilityLiveRegion="polite" style={styles.episodeError}>
                  {episodeError || progressQuery.error}
                </Text>
              ) : null}
              {episodesQuery.isLoading ? (
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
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
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading episodes"
                  haptic="selection"
                  hitSlop={8}
                  onPress={episodesQuery.refresh}>
                  <Text style={styles.episodeError}>
                    Couldn’t load episodes. {episodesQuery.error} Tap to retry.
                  </Text>
                </PressScale>
              ) : null}
              {visibleEpisodes.length ? (
                <View style={styles.episodeListWrap}>
                  <View style={styles.episodeList}>
                    {visibleEpisodes.map((episode) => {
                      const log = loggedEpisodes.find(
                        (item) => item.season === selectedSeason?.number && item.episode === episode.number
                      );
                      const waiting = !episode.airDate || getReleaseStatus(episode.airDate).kind === 'upcoming';
                      return (
                        <PressScale
                          key={episode.number}
                          accessibilityRole="checkbox"
                          accessibilityLabel={`Episode ${episode.number}: ${episode.title}${
                            log ? ', watched' : waiting ? ', not aired yet' : ''
                          }`}
                          accessibilityState={{ checked: !!log, disabled: waiting }}
                          disabled={waiting || episodeBusy}
                          haptic="selection"
                          onPress={() => void logEpisodes(!log, episode.number)}
                          style={[
                            styles.episodeRow,
                            log && styles.episodeRowDone,
                            waiting && styles.episodeRowWaiting,
                          ]}>
                          <View style={styles.episodeText}>
                            <Text style={styles.episodeTitle} numberOfLines={2}>
                              {episode.number}. {episode.title}
                            </Text>
                            <Text style={styles.episodeMeta}>
                              {log ? `Watched ${log.watchedAt.slice(0, 10)}` : episode.airDate ?? 'Date TBA'}
                            </Text>
                          </View>
                          <Ionicons
                            name={log ? 'checkmark-circle' : waiting ? 'time-outline' : 'ellipse-outline'}
                            size={22}
                            color={log ? colors.gold : colors.textSecondary}
                          />
                        </PressScale>
                      );
                    })}
                  </View>
                  {episodesCollapsible && !episodesExpanded ? (
                    <LinearGradient
                      pointerEvents="none"
                      colors={['rgba(11,10,8,0)', 'rgba(11,10,8,0)', colors.ink]}
                      locations={[0, 0.4, 1]}
                      style={styles.episodeFade}
                    />
                  ) : null}
                </View>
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
            </View>
          ) : null}

          <View style={styles.ratingCard}>
            {user ? (
              <>
                <RatingBar value={shownRating} onChange={(value) => void onRate(value)} disabled={busy} />
                {entry?.status === 'watched' ? (
                  <Text accessibilityLiveRegion="polite" style={styles.ratingHint}>{entry.watchedAt
                    ? `Watched ${new Date(entry.watchedAt).toLocaleDateString('en-IN')}`
                    : 'Saved to your watched titles.'}</Text>
                ) : shownRating ? (
                  <Text accessibilityLiveRegion="polite" style={styles.ratingHint}>
                    This {noun} has been marked watched.
                  </Text>
                ) : (
                  <Text accessibilityLiveRegion="polite" style={styles.ratingHint}>
                    Your rating and review are shared on your profile.
                  </Text>
                )}
              </>
            ) : (
              <View style={styles.signInRate}>
                <View style={styles.signInRateIcon}>
                  <Ionicons name="star-outline" size={18} color={colors.gold} />
                </View>
                <View style={styles.signInRateText}>
                  <Text style={styles.signInRateTitle}>Rate this {noun} out of 10</Text>
                  <Text style={styles.signInRateBody}>
                    Sign in to save your rating and build your diary.
                  </Text>
                </View>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Sign in to rate"
                  haptic="selection"
                  hitSlop={4}
                  onPress={() => router.push('/sign-in')}
                  style={styles.signInRateButton}>
                  <Text style={styles.signInRateButtonText}>Sign in</Text>
                </PressScale>
              </View>
            )}
          </View>

          {detail.providers.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionEyebrow}>WHERE TO WATCH</Text>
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
                    <Text style={styles.providerName} numberOfLines={1}>
                      {provider.name}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {detail.cast.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionEyebrow}>THE CAST</Text>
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
          ) : null}

          {keyCrew.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionEyebrow}>KEY CREW</Text>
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
          ) : null}

          {detail.productionCompanies.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionEyebrow}>PRODUCTION</Text>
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
          ) : null}

          <View style={styles.reviewsSection}>
            <VerdictChart stats={community} />
            <VibeChart stats={community} />
            <View style={styles.reviewsHeader}>
              <SectionHeader
                title="Reviews"
                eyebrow={
                  communityCount
                    ? `${communityRating.toFixed(1)}/10 from ${communityCount} ${communityCount === 1 ? 'rating' : 'ratings'}`
                    : `${reviews.length} ${reviews.length === 1 ? 'voice' : 'voices'} on this ${noun}`
                }
              />
              <PressScale
                haptic="selection"
                hitSlop={6}
                onPress={openReview}
                style={styles.writeSmall}>
                <Ionicons name="create-outline" size={14} color={colors.ink} />
                <Text style={styles.writeSmallText}>
                  {myReview ? 'Edit yours' : 'Write one'}
                </Text>
              </PressScale>
            </View>

            {myReview ? (
              <View style={styles.myReview}>
                <StarRating value={myReview.rating} size={12} showValue />
                <Text style={styles.myReviewBody}>{myReview.body}</Text>
                <PressScale
                  haptic="selection"
                  onPress={openReview}
                  containerStyle={styles.myReviewEditWrap}
                  style={styles.myReviewEdit}>
                  <Text style={styles.myReviewEditText}>Edit your review</Text>
                </PressScale>
              </View>
            ) : null}

            {reviews.filter((review) => !review.isMine).length ? (
              <View style={styles.reviewList}>
                {reviews
                  .filter((review) => !review.isMine && !hiddenReviews.has(review.id))
                  .slice(0, 6)
                  .map((review) => (
                    <ReviewCard
                      key={review.id}
                      review={review}
                      compact
                      onHidden={(id) =>
                        setHiddenReviews((previous) => new Set(previous).add(id))
                      }
                    />
                  ))}
              </View>
            ) : reviewsQuery.isLoading ? (
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={styles.reviewSkeletons}>
                {[0, 1].map((index) => (
                  <View key={index} style={styles.reviewSkeletonCard}>
                    <View style={styles.reviewSkeletonHeader}>
                      <Skeleton width={30} height={30} radius={15} />
                      <Skeleton width="45%" height={11} />
                    </View>
                    <View style={styles.reviewSkeletonBody}>
                      <Skeleton width={56} height={84} radius={8} />
                      <View style={styles.reviewSkeletonLines}>
                        <Skeleton width="64%" height={12} />
                        <Skeleton width="100%" height={10} />
                        <Skeleton width="88%" height={10} />
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            ) : reviewsQuery.error && !reviewsQuery.data ? (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Retry loading reviews"
                haptic="selection"
                hitSlop={8}
                onPress={reviewsQuery.refresh}
                style={styles.firstReview}>
                <Ionicons name="cloud-offline-outline" size={18} color={colors.danger} />
                <Text style={styles.firstReviewText}>
                  Couldn’t load reviews. Tap to retry.
                </Text>
              </PressScale>
            ) : !myReview ? (
              <View style={styles.firstReview}>
                <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.gold} />
                <Text style={styles.firstReviewText}>
                  No one has reviewed this {noun} yet. Be the first.
                </Text>
              </View>
            ) : null}
          </View>

          {detail.similar.length ? (
            <View style={styles.similarWrap}>
              <MovieRail
                title="If you liked this"
                eyebrow="More like it"
                movies={detail.similar}
                mediaType={mediaType}
                cardWidth={124}
              />
            </View>
          ) : null}
        </Reveal>

        <TmdbAttribution compact />
      </Animated.ScrollView>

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
              hitSlop={14}
              onPress={() => setReviewPrompt(false)}>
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
      <Text style={styles.director}>{prefix} </Text>
      {people.map((person, index) => (
        <Fragment key={person.id}>
          <PressScale
            accessibilityRole="link"
            accessibilityLabel={`${person.name}, view filmography`}
            haptic="selection"
            hitSlop={10}
            onPress={() => router.push(`/person/${person.id}`)}
            style={styles.personLinkPress}>
            <Text style={styles.personLink}>{person.name}</Text>
          </PressScale>
          {index < people.length - 1 ? <Text style={styles.director}> & </Text> : null}
        </Fragment>
      ))}
    </View>
  );
}

function DetailBackdrop({
  uri,
  recyclingKey,
  scrollY,
}: {
  uri: string;
  recyclingKey: string;
  scrollY: SharedValue<number>;
}) {
  const reducedMotion = useReducedMotion();
  const parallaxStyle = useAnimatedStyle(() => {
    if (reducedMotion) return {};
    const offset = scrollY.get();
    return {
      transform: [
        { translateY: interpolate(offset, [-160, 0, 380], [-48, 0, 110], Extrapolation.CLAMP) },
        { scale: interpolate(offset, [-160, 0, 380], [1.22, 1.05, 1.05], Extrapolation.CLAMP) },
      ],
    };
  });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, parallaxStyle]}>
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey={recyclingKey}
        transition={300}
      />
    </Animated.View>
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
  disabled,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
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
        disabled && styles.actionButtonDisabled,
      ]}>
      <Ionicons name={icon} size={16} color={active ? colors.gold : colors.text} />
      <Text style={[styles.actionLabel, active && styles.actionLabelActive]}>{label}</Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingBottom: 60 },
  loadingRoot: {
    flex: 1,
    backgroundColor: colors.ink,
  },
  loadingCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingHero: {
    height: 300,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 24,
  },
  loadingPill: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  loadingPoster: {
    marginTop: 40,
  },
  loadingBody: {
    paddingHorizontal: 20,
    paddingTop: 20,
    gap: 10,
  },
  loadingActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  hero: {
    height: 380,
    backgroundColor: colors.panel,
    overflow: 'hidden',
  },
  topFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 140,
  },
  heroButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  heroRight: { flexDirection: 'row', gap: 8 },
  playWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.94)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  playIcon: { marginLeft: 4 },
  glassButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,8,11,0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  glassButtonActive: {
    backgroundColor: 'rgba(228,87,61,0.14)',
    borderColor: 'rgba(228,87,61,0.45)',
  },
  heartLiked: {
    transform: [{ scale: 1.18 }],
  },
  main: {
    marginTop: -54,
    paddingHorizontal: 20,
    gap: 20,
  },
  titleBlock: {
    flexDirection: 'row',
    gap: 14,
    alignItems: 'flex-end',
  },
  posterWrap: {
    width: 96,
    height: 144,
    borderRadius: radius.md,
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
  titleText: {
    flex: 1,
    gap: 6,
    paddingBottom: 2,
  },
  genreRow: { flexDirection: 'row', gap: 5, flexWrap: 'wrap' },
  genrePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(233,182,76,0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.3)',
  },
  genreText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9,
    letterSpacing: 0.3,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 28,
    letterSpacing: -0.2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  meta: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  dot: {
    width: 2.5,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: colors.textFaint,
  },
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  score: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
  },
  votes: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  director: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  directorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  personLinkPress: {
    minHeight: 22,
    justifyContent: 'center',
  },
  tagline: {
    color: colors.textSecondary,
    fontFamily: fonts.displayItalic,
    fontSize: 15,
    lineHeight: 21,
    marginTop: -4,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: -4,
  },
  actionButtonWrap: { flex: 1 },
  actionButton: {
    flexDirection: 'row',
    height: 42,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  actionButtonActive: {
    backgroundColor: 'rgba(233,182,76,0.08)',
    borderColor: 'rgba(233,182,76,0.4)',
  },
  actionLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
  },
  actionLabelActive: { color: colors.gold },
  actionButtonDisabled: { opacity: 0.38 },
  actionPressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
  section: { gap: 8 },
  sectionEyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 1.6,
  },
  overview: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 21,
  },
  factGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  fact: {
    flexBasis: '46%',
    flexGrow: 1,
    gap: 2,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  factLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 9,
    letterSpacing: 0.6,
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
    width: 60,
    height: 42,
    borderRadius: 10,
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  networkLogo: { width: '100%', height: '100%' },
  networkLogoFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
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
    backgroundColor: 'rgba(233,182,76,0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.3)',
  },
  episodeCalloutBadgeText: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 0.8,
  },
  episodeCalloutBody: { flex: 1, gap: 2 },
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
    backgroundColor: 'rgba(233,182,76,0.07)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.22)',
    marginTop: -6,
  },
  releaseBannerText: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  reminderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  reminderChip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  reminderChipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  reminderText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  reminderTextActive: {
    color: colors.ink,
    fontFamily: fonts.semibold,
  },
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
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  communityLeft: { gap: 3 },
  communityScoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
  communityScore: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 28,
  },
  communityOutOf: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  communityRight: { alignItems: 'flex-end', gap: 5 },
  communityMeta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  ratingCard: {
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 12,
  },
  ratingHint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    marginTop: 8,
  },
  signInRate: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  signInRateIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.09)',
  },
  signInRateText: { flex: 1, gap: 2 },
  signInRateTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  signInRateBody: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    lineHeight: 15,
  },
  signInRateButton: {
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInRateButtonText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 10.5,
  },
  providerRow: { gap: 12, paddingRight: 20 },
  provider: { width: 58, gap: 6, alignItems: 'center' },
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
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 9,
    textAlign: 'center',
  },
  castRow: { gap: 14, paddingRight: 20 },
  castCard: { width: 72, gap: 5, alignItems: 'center' },
  castImage: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.panel,
  },
  castFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  castName: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 10,
    textAlign: 'center',
    lineHeight: 13,
  },
  castRole: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 8.5,
    textAlign: 'center',
  },
  personLink: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  crewRow: { gap: 14, paddingRight: 20 },
  crewCard: { width: 76, gap: 5, alignItems: 'center' },
  crewImage: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.panel,
  },
  crewName: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 10,
    textAlign: 'center',
    lineHeight: 13,
  },
  crewRole: {
    color: colors.gold,
    fontFamily: fonts.body,
    fontSize: 8.5,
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
  reviewsSection: { gap: 10 },
  reviewToastWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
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
    minHeight: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewToastActionText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 10.5,
  },
  reviewsHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    marginLeft: -20,
  },
  writeSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
    marginBottom: 4,
  },
  writeSmallText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 10.5,
  },
  myReview: {
    backgroundColor: 'rgba(233,182,76,0.06)',
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.28)',
    padding: 12,
    gap: 8,
  },
  myReviewBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 19,
  },
  myReviewEditWrap: { alignSelf: 'flex-start' },
  myReviewEdit: {},
  myReviewEditText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
  },
  reviewList: { gap: 10 },
  reviewsLoading: { paddingVertical: 20 },
  firstReview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  firstReviewText: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  similarWrap: { marginHorizontal: -20 },
  pressed: { opacity: 0.7 },

  seasonRow: { gap: 10 },
  seasonCard: { width: 88, gap: 6 },
  seasonPoster: {
    height: 118,
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.panel,
    borderWidth: 2,
    borderColor: colors.border,
  },
  seasonPosterActive: { borderColor: colors.gold },
  seasonName: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
  },
  seasonNameActive: { color: colors.gold },
  episodeInput: {
    color: colors.text,
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    minHeight: 46,
    fontFamily: fonts.body,
    fontSize: 13,
  },
  episodeAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.5)',
    backgroundColor: 'rgba(233,182,76,0.08)',
  },
  episodeActionText: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 12.5 },
  episodeHint: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 11.5 },
  actionErrorText: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 10,
  },
  episodeError: { color: colors.danger, fontFamily: fonts.medium, fontSize: 12.5 },
  episodeListWrap: { position: 'relative' },
  episodeList: { gap: 8 },
  episodeFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 36,
  },
  episodeToggleWrap: { alignSelf: 'center' },
  episodeToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.35)',
  },
  episodeToggleText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  episodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 11,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  episodeRowDone: { borderColor: 'rgba(233,182,76,0.35)' },
  episodeRowWaiting: { opacity: 0.55 },
  episodeText: { flex: 1, gap: 2 },
  episodeTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 13 },
  episodeMeta: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 10.5 },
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
  reviewSkeletons: { gap: 10 },
  reviewSkeletonCard: {
    padding: 12,
    gap: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  reviewSkeletonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  reviewSkeletonBody: {
    flexDirection: 'row',
    gap: 10,
  },
  reviewSkeletonLines: { flex: 1, gap: 6, paddingTop: 2 },
});
