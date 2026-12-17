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
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Extrapolation,
  FadeIn,
  Keyframe,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { RecommendationFeedbackSheet } from '@/components/ui/recommendation-feedback-sheet';
import { ReviewCard } from '@/components/ui/review-card';
import { MovieRail } from '@/components/ui/movie-rail';
import { SectionHeader } from '@/components/ui/section-header';
import { Chip } from '@/components/ui/chip';
import { PressScale } from '@/components/ui/press-scale';
import { DEFAULT_COUNTRY_CODE, countryLabel } from '@/constants/countries';
import { DURATION, EASE_OUT } from '@/constants/motion';
import { OTT_PROVIDERS, type OttProvider } from '@/constants/providers';
import { colors, fonts, backdropUrl, posterUrl, radius, spacing, typeSize } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus';
import { useAccountData } from '@/lib/account-data';
import { useAuth } from '@/lib/auth-context';
import { formatScore, releaseYear } from '@/lib/format';
import { useLibrary } from '@/lib/library-context';
import { useTabScrollToTop } from '@/lib/tab-scroll';
import { offlineHome, resolveHomeFeed } from '@/lib/offline';
import type { FeedbackAction } from '@/lib/recommendation-feedback';
import { logRecommendationImpressions, submitRecommendationFeedback } from '@/lib/recommendations';
import { COUNTDOWN_COLORS, countdownTone, getReleaseStatus } from '@/lib/release';
import { tvReleaseBadge, tvReleaseNote } from '@/lib/tv-release';
import type {
  HomeFeed,
  HomeSectionSource,
  InterestFeed,
  InterestWindow,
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

/** Height of the pinned header row, below the status bar inset. */
const HEADER_ROW_HEIGHT = 52;

const HERO_ENTER = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 14 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: EASE_OUT },
}).duration(DURATION.enter);

const openDiscover = () => router.navigate('/discover');
const openFeed = () => router.navigate('/feed');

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

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const { user, isLoading: authLoading } = useAuth();
  const { entries, getEntry, toggleWatchlist, refresh: refreshLibrary } = useLibrary();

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
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.set(event.contentOffset.y);
  });
  const headerBackgroundStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.get(), [8, 72], [0, 1], Extrapolation.CLAMP),
  }));
  const reducedMotion = useReducedMotion();
  const heroEntering = useMemo(
    () => reducedMotion
      ? FadeIn.duration(DURATION.state).easing(EASE_OUT)
      : HERO_ENTER,
    [reducedMotion]
  );
  useTabScrollToTop('index', listRef);

  const data = useMemo(() => resolveHomeFeed(feed.data), [feed.data]);
  const feedReviews = Array.isArray(reviews.data?.reviews) ? reviews.data.reviews : [];
  const personalized = user && recommendations?.personalized ? recommendations : null;
  const [firstRecommendation, ...moreRecommendations] = personalized?.rails ?? [];
  const trendingLead = data.trending[0];
  const hero = personalized?.hero ?? trendingLead ?? data.popular[0] ?? offlineHome.trending[0];
  const heroIsTrendingLead = !personalized?.hero && !!trendingLead;
  const entry = user && hero ? getEntry(hero.id) : undefined;
  const inWatchlist = entry?.status === 'watchlist';
  const isWatched = entry?.status === 'watched';
  const taste = profile?.taste ?? recommendations?.taste;
  const showTasteSetup = !personalized && !!(profile || recommendations) && !taste?.onboardingCompleted;
  const watchlist = useMemo(
    () => Object.values(entries)
      .filter((item) => item.status === 'watchlist')
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [entries]
  );
  const latestSaved = user ? watchlist[0] : undefined;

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

  const headerOverlay = (
    <View pointerEvents="box-none" style={[styles.headerOverlay, { paddingTop: insets.top }]}>
      <Animated.View
        pointerEvents="none"
        style={[styles.headerBackground, headerBackgroundStyle]}
      />
      <View pointerEvents="box-none" style={styles.headerRow}>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Cineyra, scroll to top"
          hitSlop={8}
          scaleTo={0.96}
          onPress={scrollHomeToTop}
          style={styles.brand}>
          <View style={styles.brandMark}>
            <Ionicons name="film" size={15} color={colors.ink} />
          </View>
          <Text style={styles.brandName}>CINEYRA</Text>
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

  if (!hero) {
    return <View style={styles.root}>{headerOverlay}</View>;
  }

  const heroTitleSize = width >= 700 ? 44 : width >= 420 ? 38 : width >= 360 ? 34 : 30;
  const heroTitleLineHeight = Math.round(heroTitleSize * 1.09);
  const backdrop = hero.backdropPath
    ? backdropUrl(hero.backdropPath, 'w1280')
    : posterUrl(hero.posterPath, 'w780');
  const heroGenres = hero.genreIds
    .map((id) => data.genres.find((genre) => genre.id === id)?.name)
    .filter(Boolean)
    .slice(0, 2)
    .join(' · ');
  const heroRelease = getReleaseStatus(hero.releaseDate);
  const heroTone = countdownTone(heroRelease);
  const saved = inWatchlist || isWatched;
  const watchlistLabel = isWatched ? 'Watched' : inWatchlist ? 'In watchlist' : 'Save';
  const trendingMovies = heroIsTrendingLead ? data.trending.slice(1) : data.trending;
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
      hitSlop={4}
      onPress={openHero}
      style={[
        styles.heroButton,
        user ? styles.heroButtonSecondary : styles.heroButtonPrimary,
      ]}>
      <Text style={user ? styles.heroButtonText : styles.heroButtonTextOnGold}>View details</Text>
      <Ionicons name="arrow-forward" size={14} color={user ? colors.text : colors.ink} />
    </PressScale>
  );
  const watchlistButton = (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={
        isWatched ? 'Watched, view details' : inWatchlist ? 'Remove from watchlist' : 'Save to watchlist'
      }
      accessibilityHint={user ? undefined : 'Opens sign-up to start a watchlist'}
      accessibilityState={{ disabled: actionBusy }}
      haptic="light"
      hitSlop={4}
      onPress={() => void onWatchlist()}
      disabled={actionBusy}
      style={[
        styles.heroButton,
        user && !saved ? styles.heroButtonPrimary : styles.heroButtonSecondary,
        actionBusy && styles.pressed,
      ]}>
      <Ionicons
        name={saved ? 'checkmark' : 'bookmark-outline'}
        size={14}
        color={user && !saved ? colors.ink : colors.gold}
      />
      <Text style={user && !saved ? styles.heroButtonTextOnGold : styles.heroButtonText}>
        {watchlistLabel}
      </Text>
    </PressScale>
  );

  type HomeSection = { key: string; node: React.ReactNode };
  const homeSections: HomeSection[] = [
    { key: 'shortcuts', node: user ? (
            <View style={styles.shortcuts}>
              {latestSaved ? (
                <HomeShortcut
                  icon="bookmark-outline"
                  artwork={posterUrl(latestSaved.posterPath, 'w185')}
                  title="Your watchlist"
                  detail={`${watchlist.length} saved · ${latestSaved.title}`}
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
            title={data.sections?.trending?.status === 'offline' ? 'Trending in the saved catalog' : 'Trending now'}
            movies={trendingMovies}
            ranked
            rankOffset={heroIsTrendingLead ? 1 : 0}
            cardWidth={138}
            actionLabel="Discover more"
            onAction={openDiscover}
            loading={feedLoading}
          />
    ) : null },
    { key: 'guest', node: !user && !authLoading ? (
            <View style={styles.guestInvite}>
              <Text accessibilityRole="header" style={styles.guestTitle}>Keep a watchlist</Text>
              <Text style={styles.guestBody}>
                Save films and series for later, and get picks based on what you like.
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
                      <Text style={[styles.providerLabel, active && styles.providerLabelActive]}>
                        {item.shortName}
                      </Text>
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
              <HomeShortcut
                icon="options-outline"
                title="Tune your taste profile"
                detail={personalized.tasteDna?.genres.slice(0, 3).map((bar) => bar.label).join(' · ')}
                onPress={() => router.push('/onboarding?edit=1')}
              />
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
              <HomeShortcut
                icon="chatbubble-ellipses-outline"
                title="Explore the Reel"
                onPress={openFeed}
              />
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
    { key: 'open-link', node: (
      <View style={{ paddingHorizontal: 20 }}>
        <HomeShortcut icon="link-outline" title="Open a shared link"
          detail="Continue a movie, series or review shared with you."
          onPress={() => router.push('/open-shared-link')} />
      </View>
    ) },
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
    <View style={styles.root}>
      {headerOverlay}
      <Animated.FlatList
        ref={listRef}
        data={homeSections}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => item.node}
        ItemSeparatorComponent={SectionSeparator}
        contentContainerStyle={{
          paddingBottom: Platform.select({
            web: 132,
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
          <>
            <View style={[styles.hero, { minHeight: Math.min(460, height * (user ? 0.46 : 0.52)) }]}>
              {backdrop ? (
                <HeroBackdrop uri={backdrop} recyclingKey={`hero:${hero.id}`} scrollY={scrollY} />
              ) : null}
              <LinearGradient
                colors={['rgba(8,8,11,0)', 'rgba(8,8,11,0.24)', 'rgba(8,8,11,0.88)', colors.ink]}
                locations={[0, 0.3, 0.68, 1]}
                style={StyleSheet.absoluteFill}
              />
              <LinearGradient
                colors={['rgba(8,8,11,0.9)', 'rgba(8,8,11,0.45)', 'transparent']}
                locations={[0, 0.5, 1]}
                style={styles.topFade}
              />

              <Animated.View
                key={hero.id}
                entering={heroEntering}
                style={[styles.heroContent, { paddingTop: insets.top + HEADER_ROW_HEIGHT + 16 }]}>
                <View style={styles.liveRow}>
                  <Text style={styles.heroLabel}>
                    {personalized?.hero ? 'From your recommendations' : heroIsTrendingLead && data.sections?.trending?.status !== 'offline' ? '#1 trending' : 'Featured'}
                  </Text>
                  {heroRelease.kind === 'upcoming' || heroRelease.kind === 'new' ? (
                    <View style={[styles.heroStatus, { backgroundColor: COUNTDOWN_COLORS[heroTone] }]}>
                      <Text
                        style={[
                          styles.heroStatusText,
                          heroTone === 'brand' && styles.heroStatusTextOnGold,
                        ]}>
                        {heroRelease.kind === 'new' ? 'New release' : `In ${heroRelease.days} days`}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text
                  accessibilityRole="header"
                  style={[styles.heroTitle, { fontSize: heroTitleSize, lineHeight: heroTitleLineHeight }]}
                  numberOfLines={3}>
                  {hero.title}
                </Text>
                <View style={styles.metaRow}>
                  <Text style={styles.metaText}>{releaseYear(hero.releaseDate)}</Text>
                  <View style={styles.dotSeparator} />
                  <View style={styles.ratingRow}>
                    <Ionicons name="star" size={12} color={colors.gold} />
                    <Text style={[styles.metaText, styles.metaScore]}>
                      {formatScore(hero.voteAverage)}
                    </Text>
                  </View>
                  {heroGenres ? (
                    <>
                      <View style={styles.dotSeparator} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        {heroGenres}
                      </Text>
                    </>
                  ) : null}
                </View>
                {hero.overview ? (
                  <Text style={styles.overview} numberOfLines={2}>{hero.overview}</Text>
                ) : null}
                {personalized?.hero?.reason ? (
                  <View style={styles.heroReason}>
                    <Ionicons name="sparkles" size={11} color={colors.gold} style={styles.heroReasonIcon} />
                    <Text style={styles.heroReasonText} numberOfLines={2}>
                      {personalized.hero.reason}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.actions}>
                  {user ? watchlistButton : detailsButton}
                  {user ? detailsButton : !authLoading ? watchlistButton : null}
                </View>
                {actionError ? (
                  <Text accessibilityLiveRegion="polite" style={styles.actionErrorText}>
                    {actionError}
                  </Text>
                ) : null}
              </Animated.View>
            </View>
            <View style={styles.sectionTopGap} />
          </>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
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

function HeroBackdrop({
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
    if (reducedMotion) {
      return { transform: [{ translateY: 0 }, { scale: 1 }] };
    }
    const offset = scrollY.get();
    return {
      transform: [
        { translateY: interpolate(offset, [-160, 0, 480], [-48, 0, 132], Extrapolation.CLAMP) },
        { scale: interpolate(offset, [-160, 0, 480], [1.22, 1.04, 1.04], Extrapolation.CLAMP) },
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
        priority="high"
        accessible={false}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  hero: {
    justifyContent: 'flex-end',
    backgroundColor: colors.panel,
    overflow: 'hidden',
  },
  topFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 170,
  },
  headerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
  },
  headerBackground: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(11,10,8,0.94)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerRow: {
    height: HEADER_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandMark: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,8,11,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  account: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,8,11,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  signInButton: {
    height: 38,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,8,11,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  signInText: { color: colors.text, fontFamily: fonts.bold, fontSize: 12.5 },
  heroContent: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    maxWidth: 560,
    gap: 7,
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  heroStatus: {
    paddingHorizontal: 7,
    height: 20,
    borderRadius: radius.sm,
    justifyContent: 'center',
  },
  heroStatusText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
  },
  heroStatusTextOnGold: {
    color: colors.ink,
  },
  heroLabel: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
  },
  heroTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 34,
    lineHeight: 37,
    letterSpacing: -0.4,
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
    fontSize: 13.5,
    lineHeight: 21,
    maxWidth: 420,
  },
  actionErrorText: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 8,
  },
  heroReason: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(233,182,76,0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.28)',
  },
  heroReasonIcon: {
    marginTop: 2,
  },
  heroReasonText: {
    flexShrink: 1,
    color: '#F0DDB0',
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 16,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  heroButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  heroButtonPrimary: {
    backgroundColor: colors.gold,
  },
  heroButtonTextOnGold: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 12.5,
  },
  heroButtonSecondary: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  heroButtonText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  pressed: { opacity: 0.7 },
  sectionGap: {
    height: 24,
  },
  sectionTopGap: {
    height: 6,
  },
  moreRecommendations: {
    gap: 24,
  },
  shortcuts: {
    gap: spacing.sm,
  },
  shortcut: {
    marginHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  shortcutIcon: {
    width: 36,
    height: 46,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.1)',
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
    fontSize: 11.5,
    lineHeight: 16,
  },
  guestInvite: {
    marginHorizontal: 20,
    padding: spacing.lg,
    gap: 6,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.26)',
  },
  guestTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 20, lineHeight: 24 },
  guestBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  guestActionWrap: { alignSelf: 'flex-start', marginTop: 6 },
  guestAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(233,182,76,0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.34)',
  },
  guestActionText: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 12.5,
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
    fontSize: 11,
    lineHeight: 15,
    paddingHorizontal: 20,
    marginTop: -2,
  },
  providerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  providerChipActive: {
    borderColor: 'rgba(233,182,76,0.6)',
    backgroundColor: 'rgba(233,182,76,0.08)',
  },
  providerLogo: {
    width: 20,
    height: 20,
    borderRadius: 6,
    backgroundColor: colors.panelRaised,
  },
  providerLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  providerLabelActive: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
  providerNote: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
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
    opacity: 0.55,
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
    fontSize: 11,
  },
});
