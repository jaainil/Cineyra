import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, SignedOutAvatar } from '@/components/ui/avatar';
import { RecommendationFeedbackSheet } from '@/components/ui/recommendation-feedback-sheet';
import { ReviewCard } from '@/components/ui/review-card';
import { MovieRail } from '@/components/ui/movie-rail';
import { SectionHeader } from '@/components/ui/section-header';
import { Chip } from '@/components/ui/chip';
import { DEFAULT_COUNTRY_CODE, countryLabel } from '@/constants/countries';
import { OTT_PROVIDERS, type OttProvider } from '@/constants/providers';
import { colors, fonts, backdropUrl, posterUrl, radius, spacing } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useAccountData } from '@/lib/account-data';
import { useAuth } from '@/lib/auth-context';
import { formatScore, releaseYear } from '@/lib/format';
import { useLibrary } from '@/lib/library-context';
import { offlineHome } from '@/lib/offline';
import type { FeedbackAction } from '@/lib/recommendation-feedback';
import { logRecommendationImpressions, submitRecommendationFeedback } from '@/lib/recommendations';
import { COUNTDOWN_GRADIENTS, countdownTone, getReleaseStatus } from '@/lib/release';
import { tvReleaseBadge, tvReleaseNote } from '@/lib/tv-release';
import type {
  HomeFeed,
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
  const { user } = useAuth();
  const { getEntry, toggleWatchlist, refresh: refreshLibrary } = useLibrary();

  const feed = useApi<HomeFeed>('/api/movies/home');
  const reviews = useApi<{ reviews: Review[] }>('/api/reviews?feed=1&limit=4');
  const { profile, recommendations, refreshRecommendations } = useAccountData();
  const [interestWindow, setInterestWindow] = useState<InterestWindow>('week');
  const interest = useApi<InterestFeed>(`/api/movies/interest?window=${interestWindow}`);
  const providersQuery = useApi<ProvidersPayload>('/api/movies/providers');
  const providers = providersQuery.data ? providersQuery.data.providers : OTT_PROVIDERS;
  const [provider, setProvider] = useState<number | null>(null);
  const selectedProvider =
    providers.find((item) => item.id === provider) ?? providers[0] ?? null;
  const streaming = useApi<SearchResults>(
    selectedProvider
      ? `/api/movies/discover?provider=${selectedProvider.id}&sort=popular`
      : null
  );
  const newReleases = useApi<NewTvReleasesPayload>('/api/tv/new-releases');

  const [refreshing, setRefreshing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedbackMovie, setFeedbackMovie] = useState<RecommendationMovie | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);

  const data = feed.data ?? offlineHome;
  const personalized = recommendations?.personalized ? recommendations : null;
  const hero = personalized?.hero ?? data.trending[0];
  const entry = hero ? getEntry(hero.id) : undefined;
  const inWatchlist = entry?.status === 'watchlist';
  const isWatched = entry?.status === 'watched';

  const talkMovies =
    interest.data?.movies ??
    (interest.error
      ? data.trending.slice(0, 12).map((movie) => ({ ...movie, communityCount: 0 }))
      : []);
  const talkLoading = interest.isLoading && !talkMovies.length;
  const selectedWindow =
    INTEREST_WINDOWS.find((item) => item.key === interestWindow) ?? INTEREST_WINDOWS[0];

  const streamingMovies = streaming.data?.source === 'tmdb' ? streaming.data.results : [];
  const streamingLoading = streaming.isLoading && !streamingMovies.length;

  const countryCode =
    feed.data?.country ?? providersQuery.data?.country ?? DEFAULT_COUNTRY_CODE;
  const countryName = providersQuery.data?.countryName ?? countryLabel(countryCode);
  const tvReleases = newReleases.data?.releases ?? [];
  const tvReleaseMovies: MovieSummary[] = [];
  const tvReleaseBadges: Record<number, string> = {};
  const tvReleaseNotes: Record<number, string> = {};
  for (const release of tvReleases) {
    tvReleaseMovies.push({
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
    tvReleaseBadges[release.id] = tvReleaseBadge(release);
    tvReleaseNotes[release.id] = tvReleaseNote(release);
  }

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

  // After the country is changed in onboarding, regional shelves must reload.
  const tasteCountry = profile?.taste?.country ?? recommendations?.taste?.country;
  const lastCountry = useRef<string | null>(null);
  const refreshFeed = feed.refresh;
  const refreshInterest = interest.refresh;
  const refreshProviders = providersQuery.refresh;
  const refreshNewReleases = newReleases.refresh;
  useEffect(() => {
    if (!tasteCountry) return;
    if (lastCountry.current === null) {
      lastCountry.current = tasteCountry;
      return;
    }
    if (lastCountry.current === tasteCountry) return;
    lastCountry.current = tasteCountry;
    refreshFeed();
    refreshInterest();
    refreshProviders();
    refreshNewReleases();
  }, [tasteCountry, refreshFeed, refreshInterest, refreshProviders, refreshNewReleases]);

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
    try {
      await submitRecommendationFeedback(feedbackMovie.id, action, {
        surface: 'home',
        context: { reason: feedbackMovie.reason ?? null },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setFeedbackMovie(null);
    } catch {
      // Keep the sheet open so the action can be retried.
    } finally {
      setFeedbackBusy(false);
    }
  }

  async function onWatchlist() {
    if (!hero || actionBusy) return;
    if (isWatched) {
      router.push(`/movie/${hero.id}`);
      return;
    }
    setActionBusy(true);
    const result = await toggleWatchlist(hero);
    if (!result.ok && result.needsAuth) router.push('/sign-in');
    else if (result.ok) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setActionBusy(false);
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

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.gold}
            colors={[colors.gold]}
            progressBackgroundColor={colors.panel}
          />
        }>
        <View style={[styles.hero, { height: Math.min(580, height * 0.7) }]}>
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
            colors={['rgba(8,8,11,0.35)', 'rgba(8,8,11,0.2)', colors.ink]}
            locations={[0, 0.45, 1]}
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
              <Pressable
                accessibilityLabel="Release calendar"
                onPress={() => router.push('/calendar')}
                style={({ pressed }) => [styles.headerIcon, pressed && styles.pressed]}>
                <Ionicons name="calendar-outline" size={18} color={colors.text} />
              </Pressable>
              <Pressable
                onPress={() => router.push(user ? '/profile' : '/sign-in')}
                style={({ pressed }) => [styles.account, pressed && styles.pressed]}>
                {user ? (
                  <Avatar
                    name={user.name || user.email}
                    seed={user.id}
                    size={32}
                    uri={null}
                  />
                ) : (
                  <SignedOutAvatar size={30} />
                )}
              </Pressable>
            </View>
          </View>

          <View style={styles.heroContent}>
            <View style={styles.liveRow}>
              <View style={styles.liveDot} />
              <Text style={styles.eyebrow}>
                {personalized ? 'PICKED FOR YOU' : 'TRENDING NOW · #1'}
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
            <Text style={styles.heroTitle} numberOfLines={3}>
              {hero.title}
            </Text>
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
            <Text style={styles.overview} numberOfLines={3}>
              {hero.overview || 'A film worth staying for the credits.'}
            </Text>
            {personalized?.heroReason ? (
              <View style={styles.heroReason}>
                <Ionicons name="sparkles" size={11} color={colors.gold} />
                <Text style={styles.heroReasonText} numberOfLines={1}>
                  {personalized.heroReason}
                </Text>
              </View>
            ) : null}

            <View style={styles.actions}>
              <Pressable
                onPress={() => void onWatchlist()}
                disabled={actionBusy}
                style={({ pressed }) => [
                  styles.primaryButton,
                  (inWatchlist || isWatched) && styles.primaryButtonSaved,
                  pressed && styles.ctaPressed,
                ]}>
                <Ionicons
                  name={inWatchlist || isWatched ? 'checkmark' : 'add'}
                  size={17}
                  color={inWatchlist || isWatched ? colors.gold : colors.ink}
                />
                <Text
                  style={[styles.primaryText, (inWatchlist || isWatched) && styles.primaryTextSaved]}>
                  {isWatched ? 'Watched' : inWatchlist ? 'In watchlist' : 'Watchlist'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const urls = [
                    posterUrl(hero.posterPath, 'w500'),
                    hero.backdropPath ? backdropUrl(hero.backdropPath, 'w1280') : null,
                  ].filter((url): url is string => !!url);
                  if (urls.length) void Image.prefetch(urls, 'memory-disk');
                  router.push(`/movie/${hero.id}`);
                }}
                style={({ pressed }) => [styles.ghostButton, pressed && styles.pressed]}>
                <Ionicons name="information-circle-outline" size={18} color={colors.text} />
                <Text style={styles.ghostText}>More info</Text>
              </Pressable>
            </View>
          </View>
        </View>

        <View style={styles.sections}>
          {personalized ? (
            <View style={styles.forYouSection}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Find a movie for your mood"
                onPress={() => router.push('/for-you')}
                style={({ pressed }) => [styles.moodCard, pressed && styles.pressed]}>
                <View style={styles.moodIcon}>
                  <Ionicons name="color-wand" size={18} color={colors.gold} />
                </View>
                <View style={styles.moodText}>
                  <Text style={styles.moodEyebrow}>MOOD MATCH</Text>
                  <Text style={styles.moodTitle}>What are you in the mood for?</Text>
                  <Text style={styles.moodBody}>
                    Pick a feeling, your time and who you’re watching with.
                  </Text>
                </View>
                <Ionicons name="arrow-forward" size={17} color={colors.gold} />
              </Pressable>

              {personalized.tasteDna?.genres.length ? (
                <View style={styles.dnaRow}>
                  <Text style={styles.dnaLabel}>YOUR TASTE DNA</Text>
                  <Text style={styles.dnaValue} numberOfLines={1}>
                    {personalized.tasteDna.genres.slice(0, 3).map((bar) => bar.label).join(' · ')}
                  </Text>
                </View>
              ) : null}

              {personalized.rails.map((rail) => (
                <MovieRail
                  key={rail.key}
                  title={rail.title}
                  eyebrow={rail.eyebrow}
                  movies={rail.movies}
                  cardWidth={136}
                  showReasons
                  onFeedback={setFeedbackMovie}
                />
              ))}
              <Pressable
                onPress={() => router.push('/onboarding?edit=1')}
                style={({ pressed }) => [styles.tasteLink, pressed && styles.pressed]}>
                <Ionicons name="options-outline" size={14} color={colors.gold} />
                <Text style={styles.tasteLinkText}>Tune your taste profile</Text>
              </Pressable>
            </View>
          ) : user && recommendations ? (
            <Pressable
              onPress={() => router.push('/onboarding')}
              style={({ pressed }) => [styles.tastePrompt, pressed && styles.pressed]}>
              <View style={styles.tastePromptIcon}>
                <Ionicons name="sparkles" size={17} color={colors.gold} />
              </View>
              <View style={styles.tastePromptText}>
                <Text style={styles.tastePromptTitle}>Make this home yours</Text>
                <Text style={styles.tastePromptBody}>
                  Set your country, industries and directors.
                </Text>
              </View>
              <Ionicons name="arrow-forward" size={16} color={colors.gold} />
            </Pressable>
          ) : null}

          <MovieRail
            title={`In theatres in ${countryName}`}
            eyebrow="Now showing near you"
            movies={data.nowPlaying ?? []}
            cardWidth={136}
            loading={feed.isLoading}
          />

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

          <MovieRail
            title={countryCode === 'IN' ? 'Indian cinema spotlight' : `Local cinema in ${countryName}`}
            eyebrow={`Fresh releases from ${countryName}`}
            movies={data.regional ?? []}
            cardWidth={136}
            loading={feed.isLoading}
          />

          <MovieRail
            title="Trending this week"
            eyebrow="What the world is watching"
            movies={data.trending}
            ranked
            cardWidth={138}
          />

          <View style={styles.talkSection}>
            <SectionHeader
              title="Talk of the town"
              eyebrow="Most interested · community + TMDB"
            />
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
                : `Ranked by community saves and TMDB buzz · ${selectedWindow.label}`}
            </Text>
            <MovieRail
              hideHeader
              title=""
              movies={talkMovies}
              communityCounts={Object.fromEntries(talkMovies.map((movie) => [movie.id, movie.communityCount]))}
              ranked
              cardWidth={132}
              loading={talkLoading}
            />
          </View>

          {selectedProvider ? (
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
          ) : null}

          <MovieRail
            title="Popular right now"
            eyebrow="The crowd favourites"
            movies={data.popular}
          />

          <View style={styles.community}>
            <SectionHeader
              title="From the community"
              eyebrow="Community reviews"
              actionLabel={reviews.data?.reviews.length ? 'See the reel' : undefined}
              onAction={() => router.push('/feed')}
            />
            {reviews.data?.reviews.length ? (
              <View style={styles.reviewList}>
                {reviews.data.reviews.slice(0, 2).map((review) => (
                  <ReviewCard key={review.id} review={review} compact />
                ))}
              </View>
            ) : (
              <Pressable
                onPress={() => router.push(user ? '/feed' : '/sign-in')}
                style={({ pressed }) => [styles.communityEmpty, pressed && styles.pressed]}>
                <View style={styles.communityIcon}>
                  <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.gold} />
                </View>
                <View style={styles.communityText}>
                  <Text style={styles.communityTitle}>The reel is quiet</Text>
                  <Text style={styles.communityBody}>
                    Be the first to put a film into words.
                  </Text>
                </View>
                <Ionicons name="arrow-forward" size={16} color={colors.gold} />
              </Pressable>
            )}
          </View>

          <MovieRail
            title="Top rated of all time"
            eyebrow="The canon"
            movies={data.topRated}
          />

          <MovieRail
            title={`Coming soon in ${countryName}`}
            eyebrow="Mark your calendar"
            movies={data.upcoming}
          />

          <View style={styles.footer}>
            <View style={styles.footerMark}>
              <Ionicons name="film" size={13} color={colors.ink} />
            </View>
            <Text style={styles.footerText}>
              Cineyra · cinema that understands you
            </Text>
          </View>
        </View>
      </ScrollView>

      <RecommendationFeedbackSheet
        movie={feedbackMovie}
        busy={feedbackBusy}
        onClose={() => setFeedbackMovie(null)}
        onSelect={(action) => void sendFeedback(action)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingBottom: 132 },
  hero: {
    justifyContent: 'flex-end',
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
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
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
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,8,11,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  account: {
    padding: 2,
  },
  heroContent: {
    paddingHorizontal: 20,
    paddingBottom: 22,
    gap: 9,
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
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.crimson,
  },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 2,
  },
  heroTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 46,
    lineHeight: 46,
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
    fontSize: 11.5,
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
    fontSize: 13,
    lineHeight: 19.5,
    maxWidth: 360,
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
    fontSize: 10,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  primaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.gold,
  },
  primaryButtonSaved: {
    backgroundColor: 'rgba(233,182,76,0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.5)',
  },
  primaryText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  primaryTextSaved: {
    color: colors.gold,
  },
  ghostButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 48,
    paddingHorizontal: 18,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  ghostText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  ctaPressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  pressed: { opacity: 0.7 },
  sections: {
    gap: spacing.xxl,
    paddingTop: spacing.sm,
  },
  forYouSection: {
    gap: spacing.xxl,
  },
  moodCard: {
    marginHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 15,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: 'rgba(233,182,76,0.28)',
  },
  moodIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.1)',
  },
  moodText: { flex: 1, gap: 2 },
  moodEyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    letterSpacing: 1.5,
  },
  moodTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13.5,
  },
  moodBody: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    lineHeight: 14,
  },
  dnaRow: {
    marginHorizontal: 20,
    marginTop: -8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dnaLabel: {
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    letterSpacing: 1.2,
  },
  dnaValue: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10.5,
  },
  tasteLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 20,
    marginTop: -8,
  },
  tasteLinkText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
  },
  tastePrompt: {
    marginHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  tastePromptIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.09)',
  },
  tastePromptText: { flex: 1, gap: 2 },
  tastePromptTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  tastePromptBody: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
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
  communityEmpty: {
    marginHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  communityIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(233,182,76,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  communityText: { flex: 1, gap: 2 },
  communityTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  communityBody: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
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
