import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { RecommendationFeedbackSheet } from '@/components/ui/recommendation-feedback-sheet';
import { ReviewCard } from '@/components/ui/review-card';
import { MovieRail } from '@/components/ui/movie-rail';
import { SectionHeader } from '@/components/ui/section-header';
import { Chip } from '@/components/ui/chip';
import { DEFAULT_COUNTRY_CODE, countryLabel } from '@/constants/countries';
import { OTT_PROVIDERS, type OttProvider } from '@/constants/providers';
import { colors, fonts, backdropUrl, posterUrl, radius, spacing, typeSize } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useAccountData } from '@/lib/account-data';
import { useAuth } from '@/lib/auth-context';
import { formatScore, releaseYear } from '@/lib/format';
import { useLibrary } from '@/lib/library-context';
import { useTabScrollToTop } from '@/lib/tab-scroll';
import { offlineHome } from '@/lib/offline';
import type { FeedbackAction } from '@/lib/recommendation-feedback';
import { logRecommendationImpressions, submitRecommendationFeedback } from '@/lib/recommendations';
import { COUNTDOWN_GRADIENTS, countdownTone, getReleaseStatus } from '@/lib/release';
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

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { user, isLoading: authLoading } = useAuth();
  const { entries, getEntry, toggleWatchlist, refresh: refreshLibrary } = useLibrary();

  const { profile, recommendations, refreshRecommendations } = useAccountData();
  const selectedCountry = profile?.taste?.country ?? recommendations?.taste?.country;
  const countryParam = selectedCountry ? `country=${encodeURIComponent(selectedCountry)}` : '';
  const regionalScope = { scope: user?.id, enabled: !authLoading };
  const feed = useApi<HomeFeed>(`/api/movies/home?${countryParam}`, regionalScope);
  const reviews = useApi<{ reviews: Review[] }>('/api/reviews?feed=1&limit=4', regionalScope);
  const [interestWindow, setInterestWindow] = useState<InterestWindow>('week');
  const interest = useApi<InterestFeed>(`/api/movies/interest?window=${interestWindow}&${countryParam}`, regionalScope);
  const providersQuery = useApi<ProvidersPayload>(`/api/movies/providers?${countryParam}`, regionalScope);
  const providers = providersQuery.data?.providers ?? (
    (selectedCountry ?? feed.data?.country ?? DEFAULT_COUNTRY_CODE) === DEFAULT_COUNTRY_CODE ? OTT_PROVIDERS : []
  );
  const [provider, setProvider] = useState<number | null>(null);
  const selectedProvider =
    providers.find((item) => item.id === provider) ?? providers[0] ?? null;
  const streaming = useApi<SearchResults>(
    selectedProvider
      ? `/api/movies/discover?provider=${selectedProvider.id}&sort=popular&${countryParam}`
      : null,
    regionalScope
  );
  const newReleases = useApi<NewTvReleasesPayload>(`/api/tv/new-releases?${countryParam}`, regionalScope);

  const [refreshing, setRefreshing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedbackMovie, setFeedbackMovie] = useState<RecommendationMovie | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [actionError, setActionError] = useState('');
  const listRef = useRef<React.ComponentRef<typeof FlatList<HomeSection>>>(null);
  useTabScrollToTop('index', listRef);

  const data = feed.data ?? offlineHome;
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
  const talkLoading = interest.isLoading && !talkMovies.length;
  const communityCounts = useMemo(
    () => Object.fromEntries(talkMovies.map((movie) => [movie.id, movie.communityCount])),
    [talkMovies],
  );
  const selectedWindow =
    INTEREST_WINDOWS.find((item) => item.key === interestWindow) ?? INTEREST_WINDOWS[0];

  const streamingMovies = streaming.data?.source === 'tmdb' ? streaming.data.results : [];
  const streamingLoading = streaming.isLoading && !streamingMovies.length;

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

  useFocusEffect(
    useCallback(() => {
      reviews.refresh();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id])
  );

  const recommendationRequestId = recommendations?.requestId;
  const loggedRecommendation = useRef<string | null>(null);
  useEffect(() => {
    if (!recommendations?.personalized || !recommendationRequestId) return;
    if (loggedRecommendation.current === recommendationRequestId) return;
    loggedRecommendation.current = recommendationRequestId;
    void logRecommendationImpressions(recommendations).catch(() => undefined);
  }, [recommendationRequestId, recommendations]);

  async function onRefresh() {
    setRefreshing(true);
    feed.refresh();
    reviews.refresh();
    interest.refresh();
    providersQuery.refresh();
    newReleases.refresh();
    streaming.refresh();
    await Promise.all([refreshRecommendations(true), refreshLibrary()]);
    setRefreshing(false);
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
      backdropUrl(hero.backdropPath, 'w1280'),
    ].filter((url): url is string => !!url);
    if (urls.length) void Image.prefetch(urls, 'memory-disk');
    router.push(`/movie/${hero.id}`);
  }

  if (!hero) {
    return <View style={styles.root} />;
  }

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

  const detailsButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="View details"
      onPress={openHero}
      style={({ pressed }) => [
        styles.heroButton,
        user ? styles.heroButtonSecondary : styles.heroButtonPrimary,
        pressed && styles.pressed,
      ]}>
      <Text style={user ? styles.heroButtonText : styles.heroButtonTextOnGold}>View details</Text>
      <Ionicons name="arrow-forward" size={17} color={user ? colors.text : colors.ink} />
    </Pressable>
  );
  const watchlistButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        isWatched ? 'Watched, view details' : inWatchlist ? 'Remove from watchlist' : 'Save to watchlist'
      }
      accessibilityHint={user ? undefined : 'Opens sign-up to start a watchlist'}
      onPress={() => void onWatchlist()}
      disabled={actionBusy}
      style={({ pressed }) => [
        styles.heroButton,
        user && !saved ? styles.heroButtonPrimary : styles.heroButtonSecondary,
        (pressed || actionBusy) && styles.pressed,
      ]}>
      <Ionicons
        name={saved ? 'checkmark' : 'bookmark-outline'}
        size={17}
        color={user && !saved ? colors.ink : colors.gold}
      />
      <Text style={user && !saved ? styles.heroButtonTextOnGold : styles.heroButtonText}>
        {watchlistLabel}
      </Text>
    </Pressable>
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
                  detail="Choose what you love to get better picks."
                  onPress={() => router.push('/onboarding')}
                />
              ) : (
                <HomeShortcut
                  icon="color-wand-outline"
                  title="Find a film for your mood"
                  detail="Pick a mood, how much time you have, and who’s watching."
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
    { key: 'trending', node: (
          <MovieRail
            title={data.sections?.trending?.status === 'offline' ? 'Trending in the saved catalog' : 'Trending now'}
            movies={heroIsTrendingLead ? data.trending.slice(1) : data.trending}
            ranked
            rankOffset={heroIsTrendingLead ? 1 : 0}
            cardWidth={138}
            actionLabel="Discover more"
            onAction={() => router.navigate('/discover')}
          />
    ) },
    { key: 'guest', node: !user && !authLoading ? (
            <View style={styles.guestInvite}>
              <Text accessibilityRole="header" style={styles.guestTitle}>Keep a watchlist</Text>
              <Text style={styles.guestBody}>
                Save films and series for later, and get picks based on what you like.
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create an account"
                onPress={() => router.push('/sign-in')}
                style={({ pressed }) => [styles.guestAction, pressed && styles.pressed]}>
                <Text style={styles.guestActionText}>Create an account</Text>
                <Ionicons name="arrow-forward" size={15} color={colors.gold} />
              </Pressable>
            </View>
          ) : null},
    { key: 'now-playing', node: (
          <RegionalMovieRail
            title={`In theatres in ${countryName}`}
            eyebrow="Now showing near you"
            movies={data.nowPlaying ?? []}
            source={data.sections?.nowPlaying}
            loading={authLoading || feed.isLoading}
          />
    ) },
    { key: 'tv-releases', node: (
          <MovieRail
            title="New seasons & episodes"
            eyebrow="Season premieres and fresh episodes"
            movies={tvReleaseMovies}
            mediaType="tv"
            badgeLabels={tvReleaseBadges}
            subtitles={tvReleaseNotes}
            cardWidth={136}
            loading={newReleases.isLoading}
          />
    ) },
    { key: 'regional', node: (
          <RegionalMovieRail
            title={countryCode === 'IN' ? 'Indian cinema spotlight' : `Local cinema in ${countryName}`}
            eyebrow={`Fresh releases from ${countryName}`}
            movies={data.regional ?? []}
            source={data.sections?.regional}
            loading={authLoading || feed.isLoading}
          />
    ) },
    { key: 'streaming', node: selectedProvider ? (
            <View style={styles.streamingSection}>
              <SectionHeader
                title="By streaming service"
                eyebrow={`Where to watch in ${countryName}`}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}>
                {providers.map((item) => {
                  const active = item.id === selectedProvider.id;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => setProvider(item.id)}
                      style={({ pressed }) => [
                        styles.providerChip,
                        active && styles.providerChipActive,
                        pressed && styles.pressed,
                      ]}>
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
                    </Pressable>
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
                {streaming.isLoading ? 'Checking availability…' : streamingMovies.length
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
              actionLabel={reviews.data?.reviews.length ? 'See the reel' : undefined}
              onAction={() => router.navigate('/feed')}
            />
            {reviews.data?.reviews.length ? (
              <View style={styles.reviewList}>
                {reviews.data.reviews.slice(0, 2).map((review) => (
                  <ReviewCard key={review.id} review={review} compact />
                ))}
              </View>
            ) : (
              <HomeShortcut
                icon="chatbubble-ellipses-outline"
                title="Explore the Reel"
                onPress={() => router.navigate('/feed')}
              />
            )}
          </View>
    ) },
    { key: 'talk', node: (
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
                  onPress={() => {
                    if (item.key === interestWindow) return;
                    void Haptics.selectionAsync();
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
    ) },
    { key: 'popular', node: (
          <MovieRail title={data.sections?.popular?.status === 'offline' ? 'Popular in the saved catalog' : 'Popular right now'} movies={data.popular} />
    ) },
    { key: 'top-rated', node: (
          <MovieRail
            title="Top rated of all time"
            eyebrow="The canon"
            movies={data.topRated}
          />
    ) },
    { key: 'upcoming', node: (
          <RegionalMovieRail
            title={`Coming soon in ${countryName}`}
            eyebrow="Mark your calendar"
            movies={data.upcoming}
            source={data.sections?.upcoming}
            loading={authLoading || feed.isLoading}
          />
    ) },
    { key: 'footer', node: (
          <View style={styles.footer}>
            <View style={styles.footerMark}>
              <Ionicons name="film" size={13} color={colors.ink} />
            </View>
            <Text style={styles.footerText}>
              Cineyra · cinema that understands you
            </Text>
          </View>
    ) }
  ].filter((section) => section.node != null);

  return (
    <View style={styles.root}>
      <FlatList
        ref={listRef}
        data={homeSections}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => item.node}
        ItemSeparatorComponent={() => <View style={styles.sectionGap} />}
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
<View style={[styles.hero, { minHeight: Math.min(480, height * (user ? 0.46 : 0.52)) }]}>
          {backdrop ? (
            <Image
              source={{ uri: backdrop }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={`hero:${hero.id}`}
              transition={350}
            />
          ) : null}
          <LinearGradient
            colors={['transparent', 'rgba(8,8,11,0.18)', 'rgba(8,8,11,0.94)', colors.ink]}
            locations={[0, 0.28, 0.74, 1]}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(8,8,11,0.85)', 'transparent']}
            style={styles.topFade}
          />

          <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
            <View style={styles.brand}>
              <View style={styles.brandMark}>
                <Ionicons name="film" size={15} color={colors.ink} />
              </View>
              <Text style={styles.brandName}>CINEYRA</Text>
            </View>

            <View style={styles.headerActions}>
              {user ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Notifications"
                  onPress={() => router.push('/notifications')}
                  style={({ pressed }) => [styles.headerIcon, pressed && styles.pressed]}>
                  <Ionicons name="notifications-outline" size={18} color={colors.text} />
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Release calendar"
                onPress={() => router.push('/calendar')}
                style={({ pressed }) => [styles.headerIcon, pressed && styles.pressed]}>
                <Ionicons name="calendar-outline" size={18} color={colors.text} />
              </Pressable>
              {user ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Your profile"
                  onPress={() => router.navigate('/profile')}
                  style={({ pressed }) => [styles.account, pressed && styles.pressed]}>
                  <Avatar name={user.name || user.email} seed={user.id} size={34} />
                </Pressable>
              ) : !authLoading ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/sign-in?mode=signin')}
                  style={({ pressed }) => [styles.account, pressed && styles.pressed]}>
                  <Text style={styles.signInText}>Sign in</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.heroContent}>
            <Text accessibilityRole="header" style={styles.heroTitle} numberOfLines={3}>
              {hero.title}
            </Text>
            <View style={styles.liveRow}>
              <Text style={styles.heroLabel}>
                {personalized?.hero ? 'Picked for you' : heroIsTrendingLead && data.sections?.trending?.status !== 'offline' ? '#1 trending' : 'Featured film'}
              </Text>
              {heroRelease.kind === 'upcoming' || heroRelease.kind === 'new' ? (
                <LinearGradient
                  colors={COUNTDOWN_GRADIENTS[heroTone]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.heroStatus}>
                  <Text
                    style={[
                      styles.heroStatusText,
                      heroTone === 'brand' && styles.heroStatusTextOnGold,
                    ]}>
                    {heroRelease.kind === 'new' ? 'NEW' : `IN ${heroRelease.days} DAYS`}
                  </Text>
                </LinearGradient>
              ) : null}
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaText}>{releaseYear(hero.releaseDate)}</Text>
              <View style={styles.dotSeparator} />
              <View style={styles.ratingRow}>
                <Ionicons name="star" size={12} color={colors.gold} />
                <Text style={styles.metaText}>{formatScore(hero.voteAverage)}</Text>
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
                <Ionicons name="sparkles" size={11} color={colors.gold} />
                <Text style={styles.heroReasonText} numberOfLines={1}>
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
          </View>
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

function RegionalMovieRail({ title, eyebrow, movies, source, loading }: {
  title: string;
  eyebrow: string;
  movies: MovieSummary[];
  source?: HomeSectionSource;
  loading: boolean;
}) {
  const staleLabel = source?.status === 'stale'
    ? `Last checked ${new Date(source.fetchedAt).toLocaleString()}`
    : null;
  const verified = !source || source.status === 'live' || source.status === 'stale';
  if (loading || (verified && movies.length > 0)) {
    return <MovieRail title={title} eyebrow={staleLabel ?? eyebrow} movies={movies} loading={loading} />;
  }
  return (
    <View style={styles.talkSection}>
      <SectionHeader title={title} eyebrow={staleLabel ?? undefined} />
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${title}. ${detail}` : title}
      onPress={onPress}
      style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}>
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
      <Ionicons name="chevron-forward" size={16} color={colors.gold} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  hero: {
    justifyContent: 'space-between',
    backgroundColor: colors.panel,
  },
  topFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 150,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandMark: {
    width: 27,
    height: 27,
    borderRadius: 8,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 10.5,
    letterSpacing: 3,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,8,11,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  account: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  signInText: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  heroContent: {
    paddingHorizontal: 20,
    paddingTop: spacing.xxxl,
    paddingBottom: spacing.xl,
    maxWidth: 560,
    gap: spacing.sm,
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  heroStatus: {
    paddingHorizontal: 8,
    height: 22,
    borderRadius: 6,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  heroStatusText: {
    color: '#FFFFFF',
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 0.6,
  },
  heroStatusTextOnGold: {
    color: colors.ink,
  },
  heroLabel: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: typeSize.caption,
  },
  heroTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 44,
    lineHeight: 47,
    letterSpacing: -0.6,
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
  dotSeparator: {
    width: 2.5,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: colors.textFaint,
  },
  overview: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: typeSize.body,
    lineHeight: 24,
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
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(233,182,76,0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.28)',
  },
  heroReasonText: {
    flexShrink: 1,
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: typeSize.caption,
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
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  heroButtonPrimary: {
    backgroundColor: colors.gold,
  },
  heroButtonTextOnGold: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: typeSize.secondary,
  },
  heroButtonSecondary: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  heroButtonText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: typeSize.secondary,
  },
  pressed: { opacity: 0.7 },
  sectionGap: {
    height: spacing.xxl,
  },
  sectionTopGap: {
    height: spacing.sm,
  },
  sections: {
    gap: spacing.xxl,
    paddingTop: spacing.sm,
  },
  moreRecommendations: {
    gap: spacing.xxl,
  },
  shortcuts: {
    gap: spacing.sm,
  },
  shortcut: {
    marginHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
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
  shortcutText: { flex: 1, gap: spacing.xs },
  shortcutTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: typeSize.body,
  },
  shortcutDetail: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: typeSize.secondary,
    lineHeight: 20,
  },
  guestInvite: {
    marginHorizontal: 20,
    padding: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  guestTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 26 },
  guestBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
  },
  guestAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    alignSelf: 'flex-start',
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
    gap: 8,
    paddingHorizontal: 20,
  },
  interestNote: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10,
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
    fontSize: 10,
    paddingHorizontal: 20,
    marginTop: -4,
  },
  community: {
    gap: 12,
  },
  reviewList: {
    paddingHorizontal: 20,
    gap: 12,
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
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerText: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10,
    letterSpacing: 0.2,
  },
});
