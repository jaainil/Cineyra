import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshControl,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { RecommendationFeedbackSheet } from '@/components/ui/recommendation-feedback-sheet';
import { ReviewCard } from '@/components/ui/review-card';
import { MovieRail } from '@/components/ui/movie-rail';
import { SectionHeader } from '@/components/ui/section-header';
import { Chip } from '@/components/ui/chip';
import { PressScale } from '@/components/ui/press-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { HeroArtwork } from '@/components/ui/hero-artwork';
import { Swap } from '@/components/ui/swap';
import { DEFAULT_COUNTRY_CODE, countryLabel } from '@/constants/countries';
import { OTT_PROVIDERS, type OttProvider } from '@/constants/providers';
import { transitions } from '@/constants/motion';
import { colors, fonts, backdropUrl, posterUrl, radius, spacing, typeSize } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus';
import { useAccountData } from '@/lib/account-data';
import { useAuth } from '@/lib/auth-context';
import { formatScore, releaseYear } from '@/lib/format';
import { useLibraryActions, useLibraryEntry, useLibrarySelector } from '@/lib/library-context';
import type { LibraryState } from '@/lib/library-store';
import { useTabScrollToTop } from '@/lib/tab-scroll';
import { offlineHome, resolveHomeFeed } from '@/lib/offline';
import type { FeedbackAction } from '@/lib/recommendation-feedback';
import { logRecommendationImpressions, submitRecommendationFeedback } from '@/lib/recommendations';
import { COUNTDOWN_COLORS, countdownLabel, countdownTone, getReleaseStatus } from '@/lib/release';
import { tvReleaseBadge, tvReleaseNote } from '@/lib/tv-release';
import type {
  HomeFeed,
  HomeSectionSource,
  InterestFeed,
  InterestWindow,
  LibraryEntry,
  MovieSummary,
  RecommendationMovie,
  Review,
  SearchResults,
} from '@/types/movie';
import type { NewTvReleasesPayload } from '@/types/tv';

type ProvidersPayload = {
  country: string;
  countryName: string;
  providers: OttProvider[];
};

const INTEREST_WINDOWS: { key: InterestWindow; label: string }[] = [
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'quarter', label: 'This quarter' },
  { key: 'year', label: 'This year' },
  { key: 'all', label: 'All time' },
];

const openDiscover = () => router.navigate('/discover');
const openFeed = () => router.navigate('/feed');

const HEADER_ROW_HEIGHT = 62;

function SectionSeparator() {
  return <View style={styles.sectionGap} />;
}

function regionalSectionVisible(
  source: HomeSectionSource | undefined,
  movies: MovieSummary[],
  loading: boolean
) {
  const verified = !source || source.status === 'live' || source.status === 'stale';
  return loading || !verified || movies.length > 0;
}

function latestWatchlistEntry({ entries }: LibraryState) {
  let latest: LibraryEntry | undefined;
  for (const entry of Object.values(entries)) {
    if (entry.status === 'watchlist' && (!latest || entry.updatedAt > latest.updatedAt)) latest = entry;
  }
  return latest;
}

function countWatchlist({ entries }: LibraryState) {
  return Object.values(entries).reduce((count, entry) => count + (entry.status === 'watchlist' ? 1 : 0), 0);
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { height, width } = useLayoutDimensions();
  const { user, isLoading: authLoading } = useAuth();
  const { toggleWatchlist, refresh: refreshLibrary } = useLibraryActions();
  const hasLoaded = useLibrarySelector((state) => state.hasLoaded);
  const loadError = useLibrarySelector((state) => state.loadError);
  const latestSaved = useLibrarySelector(latestWatchlistEntry);
  const watchlistCount = useLibrarySelector(countWatchlist);

  const { profile, recommendations, refreshRecommendations } = useAccountData();
  const selectedCountry = profile?.taste?.country ?? recommendations?.taste?.country;
  const countryParam = selectedCountry ? `country=${encodeURIComponent(selectedCountry)}` : '';
  const regionalScope = { scope: user?.id, enabled: !authLoading };
  const feed = useApi<HomeFeed>(`/api/movies/home?${countryParam}`, regionalScope);
  // Fetch the main feed immediately. Secondary rails are staggered after
  // auth so they do not compete with the first usable Home frame.
  const viewerKey = user?.id ?? 'guest';
  const [startup, setStartup] = useState({ viewerKey, stage: 0 });
  const stage = startup.viewerKey === viewerKey ? startup.stage : 0;
  useEffect(() => {
    if (authLoading) return;
    const secondary = setTimeout(() => setStartup({ viewerKey, stage: 1 }), 350);
    const community = setTimeout(() => setStartup({ viewerKey, stage: 2 }), 900);
    return () => { clearTimeout(secondary); clearTimeout(community); };
  }, [authLoading, viewerKey]);
  const secondaryScope = { ...regionalScope, enabled: !authLoading && stage >= 1 };
  const communityScope = { ...regionalScope, enabled: !authLoading && stage >= 2 };
  const reviews = useApi<{ reviews: Review[] }>('/api/reviews?feed=1&limit=4', communityScope);
  const [interestWindow, setInterestWindow] = useState<InterestWindow>('week');
  const interest = useApi<InterestFeed>(`/api/movies/interest?window=${interestWindow}&${countryParam}`, communityScope);
  const providersQuery = useApi<ProvidersPayload>(`/api/movies/providers?${countryParam}`, secondaryScope);
  const providers = providersQuery.data?.providers ?? (
    (selectedCountry ?? feed.data?.country ?? DEFAULT_COUNTRY_CODE) === DEFAULT_COUNTRY_CODE ? OTT_PROVIDERS : []
  );
  const [provider, setProvider] = useState<number | null>(null);
  const selectedProvider =
    providers.find((item) => item.id === provider) ?? providers[0] ?? null;
  const streaming = useApi<SearchResults>(
    selectedProvider && (providersQuery.data || providersQuery.error)
      ? `/api/movies/discover?provider=${selectedProvider.id}&sort=popular&${countryParam}`
      : null,
    secondaryScope
  );
  const newReleases = useApi<NewTvReleasesPayload>(`/api/tv/new-releases?${countryParam}`, secondaryScope);

  const [refreshing, setRefreshing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedbackMovie, setFeedbackMovie] = useState<RecommendationMovie | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [actionError, setActionError] = useState('');
  const listRef = useRef<React.ComponentRef<typeof FlatList<HomeSection>>>(null);
  const reducedMotion = useReducedMotion();
  useTabScrollToTop('index', listRef);
  const headerHeight = insets.top + HEADER_ROW_HEIGHT;
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  // Clear over the artwork, dark once the hero scrolls beneath it.
  const mastheadFill = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [32, 180], [0, 1], Extrapolation.CLAMP),
  }));

  const data = useMemo(() => resolveHomeFeed(feed.data), [feed.data]);
  const feedReviews = Array.isArray(reviews.data?.reviews) ? reviews.data.reviews : [];
  const personalized = user && recommendations?.personalized ? recommendations : null;
  const [firstRecommendation, ...moreRecommendations] = personalized?.rails ?? [];
  const trendingLead = data.trending[0];
  const hero = personalized?.hero ?? trendingLead ?? data.popular[0] ?? offlineHome.trending[0];
  const heroIsTrendingLead = !personalized?.hero && !!trendingLead;
  const entry = useLibraryEntry('movie', hero?.id ?? 0);
  const inWatchlist = entry?.status === 'watchlist';
  const isWatched = entry?.status === 'watched';
  const libraryPending = authLoading || (!!user && !hasLoaded && !loadError);
  const libraryUnavailable = !!user && !hasLoaded && !!loadError;
  const taste = profile?.taste ?? recommendations?.taste;
  const showTasteSetup = !personalized && !!(profile || recommendations) && !taste?.onboardingCompleted;

  const trendingMovies = useMemo(
    () => heroIsTrendingLead ? data.trending.slice(1) : data.trending,
    [data.trending, heroIsTrendingLead],
  );
  const talkMovies = useMemo(
    () =>
      interest.data?.movies ??
      (interest.error
        ? data.trending.slice(0, 12).map((movie) => ({ ...movie, communityCount: 0 }))
        : []),
    [interest.data, interest.error, data.trending],
  );
  const talkLoading = (stage < 2 || interest.isLoading) && !talkMovies.length;
  const communityCounts = useMemo(
    () => Object.fromEntries(talkMovies.map((movie) => [movie.id, movie.communityCount])),
    [talkMovies],
  );
  const selectedWindow =
    INTEREST_WINDOWS.find((item) => item.key === interestWindow) ?? INTEREST_WINDOWS[0];

  const streamingMovies = streaming.data?.source === 'tmdb' ? streaming.data.results : [];
  const streamingLoading = (stage < 1 || providersQuery.isLoading || streaming.isLoading) && !streamingMovies.length;

  const countryCode =
    feed.data?.country ?? providersQuery.data?.country ?? selectedCountry ?? DEFAULT_COUNTRY_CODE;
  const countryName = providersQuery.data?.countryName ?? countryLabel(countryCode);
  const { tvReleaseMovies, tvReleaseBadges, tvReleaseNotes } = useMemo(() => {
    const tvReleases = newReleases.data?.releases ?? [];
    const movies: MovieSummary[] = [];
    const badges: Record<number, string> = {};
    const notes: Record<number, string> = {};
    for (const release of tvReleases) {
    movies.push({
      id: release.id,
      mediaType: 'movie',
      title: release.title,
      overview: release.overview,
      posterPath: release.posterPath,
      backdropPath: release.backdropPath,
      releaseDate: release.releaseDate,
      voteAverage: release.voteAverage,
      voteCount: release.voteCount,
      genreIds: [],
      originalLanguage: release.originalLanguage,
      popularity: release.popularity,
    });
    badges[release.id] = tvReleaseBadge(release);
    notes[release.id] = tvReleaseNote(release);
    }
    return { tvReleaseMovies: movies, tvReleaseBadges: badges, tvReleaseNotes: notes };
  }, [newReleases.data]);

  useRefreshOnFocus(() => {
    reviews.refresh();
  }, user?.id);

  const recommendationRequestId = recommendations?.requestId;
  const loggedRecommendation = useRef<string | null>(null);
  useEffect(() => {
    if (!recommendations?.personalized || !recommendationRequestId) return;
    if (loggedRecommendation.current === recommendationRequestId) return;
    loggedRecommendation.current = recommendationRequestId;
    void logRecommendationImpressions(recommendations).catch(() => undefined);
  }, [recommendationRequestId, recommendations]);

  function scrollHomeToTop() {
    listRef.current?.scrollToOffset({ offset: 0, animated: !reducedMotion });
  }

  async function onRefresh() {
    setRefreshing(true);
    try {
      await Promise.all([
        feed.refreshAndWait(),
        reviews.refreshAndWait(),
        interest.refreshAndWait(),
        providersQuery.refreshAndWait(),
        newReleases.refreshAndWait(),
        streaming.refreshAndWait(),
        refreshRecommendations(true),
        refreshLibrary(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }

  async function sendFeedback(action: FeedbackAction) {
    if (!feedbackMovie || feedbackBusy) return;
    setFeedbackBusy(true);
    setFeedbackError('');
    try {
      await submitRecommendationFeedback(feedbackMovie.id, action, {
        surface: 'home',
        context: { reason: feedbackMovie.reason ?? null },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setFeedbackMovie(null);
    } catch (error) {
      // Keep the sheet open so the action can be retried — and say why.
      setFeedbackError(
        error instanceof Error ? error.message : 'Could not save your feedback. Try again.',
      );
    } finally {
      setFeedbackBusy(false);
    }
  }

  async function onWatchlist() {
    if (!hero || actionBusy) return;
    if (!user) {
      router.push('/sign-in');
      return;
    }
    if (isWatched) {
      openHero();
      return;
    }
    setActionBusy(true);
    setActionError('');
    const result = await toggleWatchlist(hero);
    if (!result.ok && result.needsAuth) router.push('/sign-in');
    else if (result.ok) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else if (!result.ok) {
      setActionError(result.error ?? 'Could not save. Check your connection and try again.');
    }
    setActionBusy(false);
  }

  function openHero() {
    if (!hero) return;
    const urls = [
      posterUrl(hero.posterPath, 'w500'),
      hero.backdropPath ? backdropUrl(hero.backdropPath, 'w1280') : posterUrl(hero.posterPath, 'w780'),
    ].filter((url): url is string => !!url);
    if (urls.length) void Image.prefetch(urls, 'memory-disk').catch(() => {});
    router.push(`/movie/${hero.id}`);
  }

  const masthead = (
    <View
      pointerEvents="box-none"
      style={[styles.masthead, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(12,12,13,0.66)', 'rgba(12,12,13,0.34)', 'rgba(12,12,13,0)']}
        locations={[0, 0.5, 1]}
        style={[styles.mastheadLayer, { height: headerHeight + 36 }]}
      />
      <Animated.View
        pointerEvents="none"
        style={[styles.mastheadLayer, { height: headerHeight + 16 }, mastheadFill]}>
        <LinearGradient
          colors={[colors.ink, colors.ink, 'rgba(12,12,13,0)']}
          locations={[0, 0.76, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <View style={styles.headerRow}>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Cineyra, scroll to top"
          onPress={scrollHomeToTop}
          style={styles.brand}>
          <Text style={styles.brandName}>Cineyra</Text>
        </PressScale>

        <View style={styles.headerActions}>
          {user ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Notifications"
              haptic="selection"
              hitSlop={4}
              onPress={() => router.push('/notifications')}
              style={styles.headerIcon}>
              <Ionicons name="notifications-outline" size={18} color={colors.text} />
            </PressScale>
          ) : null}
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Release calendar"
            haptic="selection"
            hitSlop={4}
            onPress={() => router.push('/calendar')}
            style={styles.headerIcon}>
            <Ionicons name="calendar-outline" size={18} color={colors.text} />
          </PressScale>
          {user ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Your profile"
              haptic="selection"
              hitSlop={4}
              onPress={() => router.navigate('/profile')}
              style={styles.account}>
              <Avatar name={user.name || user.email} seed={user.id} size={32} />
            </PressScale>
          ) : !authLoading ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Sign in"
              haptic="selection"
              hitSlop={4}
              onPress={() => router.push('/sign-in?mode=signin')}
              style={styles.signInButton}>
              <Text style={styles.signInText}>Sign in</Text>
            </PressScale>
          ) : null}
        </View>
      </View>
    </View>
  );

  const sideInsets = { paddingLeft: insets.left, paddingRight: insets.right };

  if (!hero) {
    return <View style={[styles.root, sideInsets]}>{masthead}</View>;
  }

  const safeWidth = width - insets.left - insets.right;
  const wide = safeWidth >= 720;
  // Keeps hero text on the same left edge as the centred page below it.
  const heroGutter = 20 + Math.max(0, (safeWidth - 1280) / 2);
  const heroTitleSize = wide ? Math.min(78, Math.max(60, Math.round(safeWidth / 15))) : safeWidth >= 360 ? 56 : 48;
  const heroTitleLineHeight = Math.round(heroTitleSize * 1.12);
  const backdrop = hero.backdropPath
    ? backdropUrl(hero.backdropPath, 'w1280')
    : posterUrl(hero.posterPath, 'w780');
  const heroMinHeight = headerHeight + (wide ? 500 : Math.min(520, Math.max(400, height * 0.58)));
  const heroGenres = hero.genreIds
    .map((id) => data.genres.find((genre) => genre.id === id)?.name)
    .filter(Boolean)
    .slice(0, 2)
    .join(' · ');
  const heroRelease = getReleaseStatus(hero.releaseDate);
  const heroTone = countdownTone(heroRelease);
  const heroReleaseLabel = heroRelease.kind === 'new'
    ? 'New release'
    : heroRelease.kind === 'upcoming' && heroRelease.days !== null ? countdownLabel(heroRelease.days) : null;
  const saved = inWatchlist || isWatched;
  const watchlistIcon = libraryUnavailable ? 'refresh-outline' : saved ? 'checkmark' : 'bookmark-outline';
  const watchlistLabel = libraryUnavailable ? 'Retry' : actionBusy ? 'Updating…' : isWatched ? 'Watched' : inWatchlist ? 'Saved' : 'Save';
  const heroYear = hero.releaseDate ? releaseYear(hero.releaseDate) : null;
  const heroScore = hero.voteAverage > 0;
  const feedLoading = authLoading || feed.isLoading;
  const nowPlayingVisible = regionalSectionVisible(
    data.sections?.nowPlaying,
    data.nowPlaying ?? [],
    feedLoading
  );
  const regionalVisible = regionalSectionVisible(
    data.sections?.regional,
    data.regional ?? [],
    feedLoading
  );
  const upcomingVisible = regionalSectionVisible(
    data.sections?.upcoming,
    data.upcoming ?? [],
    feedLoading
  );
  const talkVisible = talkMovies.length > 0 || talkLoading || !!interest.error;
  const tvReleasesVisible = tvReleaseMovies.length > 0 || stage < 1 || newReleases.isLoading;

  const detailsButton = (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel="View details"
      haptic="selection"
      onPress={openHero}
      style={[styles.heroButton, styles.heroButtonPrimary]}>
      <Text style={styles.heroButtonTextOnGold}>View details</Text>
      <Ionicons name="arrow-forward" size={16} color={colors.ink} />
    </PressScale>
  );
  const watchlistButton = libraryPending ? (
    <View style={[styles.heroButton, styles.heroButtonSecondary, styles.heroWatchlist]}>
      <Skeleton width={16} height={14} />
      <Skeleton width={45} height={12} />
    </View>
  ) : (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={
        libraryUnavailable ? 'Retry loading your library'
          : isWatched ? 'Watched, view details' : inWatchlist ? 'Remove from watchlist' : 'Save to watchlist'
      }
      accessibilityHint={user ? undefined : 'Opens sign-up to start a watchlist'}
      accessibilityState={{ disabled: actionBusy, busy: actionBusy }}
      haptic="light"
      onPress={() => void (libraryUnavailable ? refreshLibrary() : onWatchlist())}
      disabled={actionBusy}
      style={[
        styles.heroButton,
        styles.heroButtonSecondary,
        styles.heroWatchlist,
        actionBusy && styles.pressed,
      ]}>
      <Swap id={watchlistIcon}>
        <Ionicons name={watchlistIcon} size={16} color={colors.gold} />
      </Swap>
      <Text style={styles.heroButtonText}>{watchlistLabel}</Text>
    </PressScale>
  );

  type HomeSection = { key: string; node: React.ReactNode };
  const homeSections: HomeSection[] = [
    { key: 'shortcuts', node: user ? (
            <View style={[styles.shortcuts, wide && styles.shortcutsWide]}>
              {latestSaved ? (
                <HomeShortcut
                  icon="bookmark-outline"
                  artwork={posterUrl(latestSaved.posterPath, 'w185')}
                  title="Your watchlist"
                  detail={`${watchlistCount} saved · ${latestSaved.title}`}
                  onPress={() => router.navigate('/library?segment=watchlist')}
                />
              ) : null}
              {showTasteSetup ? (
                <HomeShortcut
                  icon="sparkles-outline"
                  title="Set up your taste profile"
                  detail="Rate films you have seen to tune your recommendations."
                  onPress={() => router.push('/onboarding')}
                />
              ) : (
                <HomeShortcut
                  icon="color-wand-outline"
                  title="Find a film for your mood"
                  detail="Mood, runtime and company, matched to your rated films."
                  onPress={() => router.push('/for-you')}
                />
              )}
            </View>
          ) : null},
    { key: 'first-rec', node: firstRecommendation ? (
            <MovieRail
              key={firstRecommendation.key}
              title={firstRecommendation.title}
              movies={firstRecommendation.movies}
              showReasons
              onFeedback={setFeedbackMovie}
            />
          ) : null},
    { key: 'trending', node: trendingMovies.length > 0 || feedLoading ? (
          <MovieRail
            title={data.sections?.trending?.status === 'offline' ? 'From the catalog' : 'Trending now'}
            caption={data.sections?.trending?.status === 'offline' ? 'Browse the saved film catalog' : undefined}
            movies={trendingMovies}
            ranked
            rankOffset={heroIsTrendingLead ? 1 : 0}
            cardWidth={wide ? 158 : 134}
            actionLabel="Discover more"
            onAction={openDiscover}
            loading={feedLoading}
          />
    ) : null },
    { key: 'guest', node: !user && !authLoading ? (
            <View style={styles.guestInvite}>
              <View style={styles.guestKicker}>
                <Ionicons name="bookmark-outline" size={15} color={colors.gold} />
                <Text style={styles.heroLabel}>Your watchlist</Text>
              </View>
              <Text accessibilityRole="header" style={styles.guestTitle}>Make a list for later</Text>
              <Text style={styles.guestBody}>
                Save films and series you want to watch. The more you rate, the better your recommendations.
              </Text>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Create an account"
                haptic="selection"
                hitSlop={4}
                onPress={() => router.push('/sign-in')}
                containerStyle={styles.guestActionWrap}
                style={styles.guestAction}>
                <Text style={styles.guestActionText}>Create an account</Text>
                <Ionicons name="arrow-forward" size={15} color={colors.gold} />
              </PressScale>
            </View>
          ) : null},
    { key: 'now-playing', node: nowPlayingVisible ? (
          <RegionalMovieRail
            title={`In theatres in ${countryName}`}
            movies={data.nowPlaying ?? []}
            source={data.sections?.nowPlaying}
            loading={feedLoading}
          />
    ) : null },
    { key: 'tv-releases', node: tvReleasesVisible ? (
          <MovieRail
            title="New seasons & episodes"
            movies={tvReleaseMovies}
            mediaType="tv"
            badgeLabels={tvReleaseBadges}
            subtitles={tvReleaseNotes}
            cardWidth={136}
            loading={stage < 1 || newReleases.isLoading}
          />
    ) : null },
    { key: 'regional', node: regionalVisible ? (
          <RegionalMovieRail
            title={countryCode === 'IN' ? 'Indian cinema spotlight' : `Local cinema in ${countryName}`}
            movies={data.regional ?? []}
            source={data.sections?.regional}
            loading={feedLoading}
          />
    ) : null },
    { key: 'streaming', node: selectedProvider ? (
            <View style={styles.streamingSection}>
              <SectionHeader
                title="By streaming service"
                caption={`Where to watch in ${countryName}`}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}>
                {providers.map((item) => {
                  const active = item.id === selectedProvider.id;
                  return (
                    <PressScale
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      haptic="selection"
                      hitSlop={4}
                      onPress={() => setProvider(item.id)}
                      style={[styles.providerChip, active && styles.providerChipActive]}>
                      {item.logoPath ? (
                        <Image
                          source={{ uri: posterUrl(item.logoPath, 'w185') ?? '' }}
                          style={styles.providerLogo}
                          contentFit="cover"
                        />
                      ) : null}
                      <Animated.Text style={[styles.providerLabel, transitions.label, active && styles.providerLabelActive]}>
                        {item.shortName}
                      </Animated.Text>
                    </PressScale>
                  );
                })}
              </ScrollView>
              <MovieRail
                hideHeader
                title=""
                movies={streamingMovies}
                cardWidth={128}
                loading={streamingLoading}
              />
              <Text style={styles.providerNote}>
                {streamingLoading
                  ? 'Checking availability…'
                  : streaming.error
                    ? `Availability for ${selectedProvider.name} is temporarily unavailable.`
                    : streamingMovies.length
                      ? `Popular on ${selectedProvider.name} · Availability by JustWatch`
                      : `No verified results for ${selectedProvider.name} right now.`}
              </Text>
            </View>
          ) : null},
    { key: 'personalized', node: personalized ? (
            <View style={styles.moreRecommendations}>
              {moreRecommendations.map((rail) => (
                <MovieRail
                  key={rail.key}
                  title={rail.title}
                  movies={rail.movies}
                  showReasons
                  onFeedback={setFeedbackMovie}
                />
              ))}
              <View style={styles.shortcuts}>
                <HomeShortcut
                  icon="options-outline"
                  title="Tune your taste profile"
                  detail={personalized.tasteDna?.genres.slice(0, 3).map((bar) => bar.label).join(' · ')}
                  onPress={() => router.push('/onboarding?edit=1')}
                />
              </View>
            </View>
          ) : null},
    { key: 'community', node: (
          <View style={styles.community}>
            <SectionHeader
              title="From the community"
              actionLabel={feedReviews.length ? 'See the reel' : undefined}
              onAction={openFeed}
            />
            {feedReviews.length ? (
              <View style={styles.reviewList}>
                {feedReviews.slice(0, 2).map((review) => (
                  <ReviewCard key={review.id} review={review} compact />
                ))}
              </View>
            ) : (
              <View style={styles.shortcuts}>
                <HomeShortcut
                  icon="chatbubble-ellipses-outline"
                  title="Explore the Reel"
                  onPress={openFeed}
                />
              </View>
            )}
          </View>
    ) },
    { key: 'talk', node: talkVisible ? (
          <View style={styles.talkSection}>
            <SectionHeader title="Talk of the town" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}>
              {INTEREST_WINDOWS.map((item) => (
                <Chip
                  key={item.key}
                  label={item.label}
                  active={interestWindow === item.key}
                  haptic={item.key !== interestWindow}
                  onPress={() => {
                    if (item.key === interestWindow) return;
                    setInterestWindow(item.key);
                  }}
                />
              ))}
            </ScrollView>
            <Text style={styles.interestNote}>
              {talkLoading
                ? `Loading ${selectedWindow.label.toLowerCase()}…`
                : interest.error
                  ? 'Community ranking is temporarily unavailable — showing trending instead.'
                  : `Ranked by public reviews and TMDB buzz · ${selectedWindow.label}`}
            </Text>
            <MovieRail
              hideHeader
              title=""
              movies={talkMovies}
              communityCounts={communityCounts}
              ranked
              cardWidth={132}
              loading={talkLoading}
            />
          </View>
    ) : null },
    { key: 'popular', node: data.popular.length > 0 || feedLoading ? (
          <MovieRail
            title={data.sections?.popular?.status === 'offline' ? 'Popular in the saved catalog' : 'Popular right now'}
            movies={data.popular}
            loading={feedLoading}
          />
    ) : null },
    { key: 'top-rated', node: data.topRated.length > 0 || feedLoading ? (
          <MovieRail
            title="Top rated of all time"
            movies={data.topRated}
            loading={feedLoading}
          />
    ) : null },
    { key: 'upcoming', node: upcomingVisible ? (
          <RegionalMovieRail
            title={`Coming soon in ${countryName}`}
            movies={data.upcoming}
            source={data.sections?.upcoming}
            loading={feedLoading}
          />
    ) : null },
    { key: 'footer', node: (
          <View style={styles.footer}>
            <View style={styles.footerMark}>
              <Ionicons name="film" size={13} color={colors.ink} />
            </View>
            <Text style={styles.footerText}>
              Cineyra · film diary, watchlist and reviews
            </Text>
          </View>
    ) }
  ].filter((section) => section.node != null);

  return (
    <View style={[styles.root, sideInsets]}>
      {masthead}
      <Animated.FlatList
        ref={listRef}
        data={homeSections}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => <View style={styles.pageWidth}>{item.node}</View>}
        ItemSeparatorComponent={SectionSeparator}
        contentContainerStyle={{
          paddingBottom: Platform.select({
            web: insets.bottom + 104,
            ios: insets.bottom + spacing.xxl,
            default: spacing.xxl,
          }),
        }}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
        initialNumToRender={3}
        windowSize={5}
        maxToRenderPerBatch={4}
        ListHeaderComponent={
          <View style={styles.spotlight}>
            <View style={[styles.hero, {
              minHeight: heroMinHeight,
            }]}>
              <HeroArtwork
                scrollY={scrollY}
                height={heroMinHeight}
                overlay={
                  <>
                    <LinearGradient
                      colors={wide
                        ? [colors.ink, 'rgba(12,12,13,0.88)', 'rgba(12,12,13,0.24)', 'rgba(12,12,13,0.06)']
                        : ['rgba(12,12,13,0)', 'rgba(12,12,13,0.06)', 'rgba(12,12,13,0.78)', colors.ink]}
                      locations={wide ? [0, 0.29, 0.73, 1] : [0, 0.22, 0.56, 1]}
                      start={wide ? { x: 0, y: 0.5 } : { x: 0.5, y: 0 }}
                      end={wide ? { x: 1, y: 0.5 } : { x: 0.5, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                    {wide ? (
                      <LinearGradient
                        colors={['rgba(12,12,13,0)', 'rgba(12,12,13,0.12)', colors.ink]}
                        locations={[0, 0.55, 1]}
                        style={StyleSheet.absoluteFill}
                      />
                    ) : null}
                  </>
                }>
                <LinearGradient
                  colors={[colors.panelInset, colors.panelRaised]}
                  start={{ x: 0, y: 1 }}
                  end={{ x: 1, y: 0 }}
                  style={StyleSheet.absoluteFill}
                />
                {!backdrop ? (
                  <View style={[styles.reel, wide && styles.reelWide]}>
                    <View style={styles.reelMiddle}>
                      <View style={styles.reelInner}>
                        <Ionicons name="film-outline" size={56} color={colors.goldBorderStrong} />
                      </View>
                    </View>
                  </View>
                ) : null}
                {backdrop ? (
                  <Image
                    source={backdrop}
                    style={wide && !hero.backdropPath ? styles.posterArtwork : StyleSheet.absoluteFill}
                    contentFit="cover"
                    contentPosition={hero.backdropPath ? 'center' : 'top center'}
                    cachePolicy="memory-disk"
                    recyclingKey={`hero:${hero.id}`}
                    transition={reducedMotion ? 0 : 180}
                    priority="high"
                    accessible={false}
                  />
                ) : null}
              </HeroArtwork>
              <View
                style={[
                  styles.heroContent,
                  { paddingTop: headerHeight + 48 },
                  wide && { maxWidth: 640 + heroGutter, paddingLeft: heroGutter },
                ]}>
                {/* Offline picks give way to the live hero; ease that change in. */}
                <Swap id={hero.id} variant="rise" style={styles.heroCopy}>
                <View style={styles.liveRow}>
                  <Text style={styles.heroLabel}>
                    {personalized?.hero ? 'Picked for you' : heroIsTrendingLead && data.sections?.trending?.status !== 'offline' ? '#1 trending' : 'The spotlight'}
                  </Text>
                  {heroReleaseLabel ? (
                    <View style={styles.heroStatus}>
                      <View style={[styles.heroStatusDot, { backgroundColor: COUNTDOWN_COLORS[heroTone] }]} />
                      <Text style={styles.heroStatusText}>{heroReleaseLabel}</Text>
                    </View>
                  ) : null}
                </View>
                <Text
                  accessibilityRole="header"
                  style={[styles.heroTitle, { fontSize: heroTitleSize, lineHeight: heroTitleLineHeight }]}
                  numberOfLines={3}>
                  {hero.title}
                </Text>
                {heroYear || heroScore || heroGenres ? (
                  <View style={styles.metaRow}>
                    {heroYear ? <Text style={styles.metaText}>{heroYear}</Text> : null}
                    {heroYear && heroScore ? <View style={styles.dotSeparator} /> : null}
                    {heroScore ? (
                      <View style={styles.ratingRow}>
                        <Ionicons name="star" size={12} color={colors.gold} />
                        <Text style={[styles.metaText, styles.metaScore]}>
                          {formatScore(hero.voteAverage)}
                        </Text>
                      </View>
                    ) : null}
                    {heroGenres ? (
                      <>
                        {heroYear || heroScore ? <View style={styles.dotSeparator} /> : null}
                        <Text style={styles.metaText}>{heroGenres}</Text>
                      </>
                    ) : null}
                  </View>
                ) : null}
                {hero.overview ? (
                  <Text style={styles.overview} numberOfLines={2}>{hero.overview}</Text>
                ) : null}
                {personalized?.hero?.reason ? (
                  <View style={styles.heroReason}>
                    <Text style={styles.heroReasonText} numberOfLines={2}>
                      {personalized.hero.reason}
                    </Text>
                  </View>
                ) : null}

                </Swap>

                <View style={styles.actions}>
                  {detailsButton}
                  {watchlistButton}
                </View>
                {actionError ? (
                  <Text accessibilityLiveRegion="polite" style={styles.actionErrorText}>
                    {actionError}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            progressViewOffset={headerHeight}
            tintColor={colors.gold}
            colors={[colors.gold]}
            progressBackgroundColor={colors.panel}
          />
        }
      />

      <RecommendationFeedbackSheet
        movie={feedbackMovie}
        busy={feedbackBusy}
        error={feedbackError || undefined}
        onClose={() => { setFeedbackMovie(null); setFeedbackError(''); }}
        onSelect={(action) => void sendFeedback(action)}
      />
    </View>
  );
}

function RegionalMovieRail({ title, movies, source, loading }: {
  title: string;
  movies: MovieSummary[];
  source?: HomeSectionSource;
  loading: boolean;
}) {
  const staleLabel = source?.status === 'stale'
    ? `Last checked ${new Date(source.fetchedAt).toLocaleString()}`
    : null;
  const verified = !source || source.status === 'live' || source.status === 'stale';
  if (loading || (verified && movies.length > 0)) {
    return <MovieRail title={title} caption={staleLabel ?? undefined} movies={movies} loading={loading} />;
  }
  return (
    <View style={styles.talkSection}>
      <SectionHeader title={title} caption={staleLabel ?? undefined} />
      <Text style={styles.interestNote}>
        {verified ? 'No releases found for this country.' : 'Release information is temporarily unavailable.'}
      </Text>
    </View>
  );
}

function HomeShortcut({
  icon,
  artwork,
  title,
  detail,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  artwork?: string | null;
  title: string;
  detail?: string;
  onPress: () => void;
}) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={detail ? `${title}. ${detail}` : title}
      haptic="selection"
      onPress={onPress}
      style={styles.shortcut}>
      <View style={styles.shortcutIcon}>
        <Ionicons name={icon} size={19} color={colors.gold} />
        {artwork ? <Image source={artwork} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      </View>
      <View style={styles.shortcutText}>
        <Text style={styles.shortcutTitle}>{title}</Text>
        {detail ? (
          <Text style={styles.shortcutDetail} numberOfLines={2}>{detail}</Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={15} color={colors.gold} />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  pageWidth: { width: '100%', maxWidth: 1280, alignSelf: 'center' },
  spotlight: { paddingBottom: 4 },
  hero: { justifyContent: 'flex-end' },
  posterArtwork: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: '63%',
  },
  reel: {
    position: 'absolute',
    top: -28,
    right: -66,
    width: 290,
    height: 290,
    borderRadius: 145,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reelWide: { top: 27, right: 42, width: 360, height: 360, borderRadius: 180 },
  reelMiddle: {
    width: '80%',
    height: '80%',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reelInner: {
    width: '57%',
    height: '57%',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  masthead: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2 },
  mastheadLayer: { position: 'absolute', top: 0, left: 0, right: 0 },
  headerRow: {
    width: '100%',
    maxWidth: 1280,
    alignSelf: 'center',
    minHeight: HEADER_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  brand: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandName: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: -0.4,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(12,12,13,0.40)',
  },
  account: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  signInButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(12,12,13,0.40)',
  },
  signInText: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  heroContent: {
    paddingHorizontal: 20,
    paddingBottom: 24,
    maxWidth: 590,
    gap: 8,
  },
  heroCopy: { gap: 8 },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  heroStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    height: 26,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(12,12,13,0.46)',
  },
  heroStatusDot: { width: 6, height: 6, borderRadius: 3 },
  heroStatusText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  heroLabel: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 13 },
  heroTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    letterSpacing: -0.7,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  metaText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: typeSize.secondary,
    flexShrink: 1,
  },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaScore: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
  dotSeparator: {
    width: 2.5,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: colors.textFaint,
  },
  overview: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 22,
    maxWidth: 460,
  },
  actionErrorText: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
  },
  heroReason: { maxWidth: '100%' },
  heroReasonText: { color: colors.gold, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  heroButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  heroButtonPrimary: {
    backgroundColor: colors.gold,
  },
  heroButtonTextOnGold: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  heroButtonSecondary: {
    backgroundColor: 'rgba(250,243,233,0.15)',
  },
  heroWatchlist: { minWidth: 120 },
  heroButtonText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  pressed: { opacity: 0.7 },
  sectionGap: {
    height: 32,
  },
  moreRecommendations: {
    gap: 32,
  },
  shortcuts: {
    paddingHorizontal: 20,
    gap: spacing.sm,
  },
  shortcutsWide: { flexDirection: 'row', gap: spacing.md },
  shortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
  },
  shortcutIcon: {
    width: 36,
    height: 46,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldTint,
    overflow: 'hidden',
  },
  shortcutText: { flex: 1, gap: 2 },
  shortcutTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 13.5,
  },
  shortcutDetail: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 16,
  },
  guestInvite: {
    marginHorizontal: 20,
    padding: 20,
    gap: 7,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
  },
  guestKicker: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  guestTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 32, lineHeight: 36 },
  guestBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 22,
    maxWidth: 430,
  },
  guestActionWrap: { alignSelf: 'flex-start', marginTop: 4 },
  guestAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.goldTint,
  },
  guestActionText: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  talkSection: {
    gap: 10,
  },
  streamingSection: {
    gap: 10,
  },
  chipRow: {
    gap: 7,
    paddingHorizontal: 20,
  },
  interestNote: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 15,
    paddingHorizontal: 20,
    marginTop: -2,
  },
  providerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.panel,
  },
  providerChipActive: { backgroundColor: colors.text },
  providerLogo: {
    width: 20,
    height: 20,
    borderRadius: 6,
    backgroundColor: colors.panelRaised,
  },
  providerLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  providerLabelActive: { color: colors.ink },
  providerNote: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 15,
    paddingHorizontal: 20,
    marginTop: -4,
  },
  community: {
    gap: 12,
  },
  reviewList: {
    paddingHorizontal: 20,
    gap: 10,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: spacing.lg,
    paddingHorizontal: 20,
  },
  footerMark: {
    width: 20,
    height: 20,
    borderRadius: 6,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerText: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
});
