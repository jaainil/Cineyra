import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/components/ui/chip';
import { DiscoveryBackButton, DiscoveryHeading, discoveryStyles } from '@/components/ui/discovery-screen';
import { EmptyState } from '@/components/ui/empty-state';
import { PosterCard } from '@/components/ui/poster-card';
import { PressScale } from '@/components/ui/press-scale';
import { RecommendationFeedbackSheet } from '@/components/ui/recommendation-feedback-sheet';
import { colors, fonts, radius, spacing, touchTarget } from '@/constants/tokens';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { useAccountData } from '@/lib/account-data';
import { useAuth } from '@/lib/auth-context';
import type { FeedbackAction } from '@/lib/recommendation-feedback';
import {
  getContextualRecommendations,
  logContextualImpressions,
  submitRecommendationFeedback,
} from '@/lib/recommendations';
import { VIBES } from '@/lib/vibes';
import type {
  ContextualRecommendation,
  RecommendationCompany,
  RecommendationContext,
  RecommendationMovie,
} from '@/types/movie';

const DURATIONS: { key: string; label: string; maxRuntime: number | null }[] = [
  { key: 'any', label: 'Any length', maxRuntime: null },
  { key: 'short', label: 'Under 90 min', maxRuntime: 90 },
  { key: 'standard', label: '90–120 min', maxRuntime: 120 },
  { key: 'long', label: 'Over 2 hours', maxRuntime: 300 },
];

const COMPANIES: { key: RecommendationCompany | null; label: string }[] = [
  { key: 'solo', label: 'Just me' },
  { key: 'partner', label: 'Partner' },
  { key: 'friends', label: 'Friends' },
  { key: 'family', label: 'Family' },
  { key: null, label: 'Anyone' },
];

export default function ForYouScreen() {
  const insets = useSafeAreaInsets();
  const { user, isLoading } = useAuth();
  if (user) return <ForYouContent key={user.id} />;

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.sm, paddingHorizontal: spacing.lg }]}>
      <View style={styles.topBar}>
        <DiscoveryBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
      {isLoading ? (
        <View style={[styles.stateBox, styles.loadingBox]}>
          <ActivityIndicator color={colors.gold} />
          <Text accessibilityLiveRegion="polite" style={styles.stateText}>Checking your session…</Text>
        </View>
      ) : (
        <EmptyState
          icon="sparkles-outline"
          title="Sign in to use Mood Match"
          body="Find films for your mood with recommendations tailored to you."
          actionLabel="Sign in"
          onAction={() => router.push('/sign-in')}
        />
      )}
    </View>
  );
}

function ForYouContent() {
  const insets = useSafeAreaInsets();
  const { width } = useLayoutDimensions();
  const { profile, profileLoading, recommendations } = useAccountData();
  const [moods, setMoods] = useState<string[]>([]);
  const [duration, setDuration] = useState('any');
  const [company, setCompany] = useState<RecommendationCompany | null>('solo');
  const [chosenExploration, setExploration] = useState<number>();
  const savedExploration = profile?.taste?.discoveryLevel ?? recommendations?.taste?.discoveryLevel;
  const waitingForExploration = chosenExploration == null && savedExploration == null && profileLoading;
  const exploration = chosenExploration ?? savedExploration ?? 25;
  const [result, setResult] = useState<ContextualRecommendation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<{
    movie: RecommendationMovie;
    lineup: ContextualRecommendation;
  } | null>(null);
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const started = useRef(false);

  const columns = width > 1000 ? 5 : width > 700 ? 4 : width < 360 ? 2 : 3;
  const gap = 12;
  const horizontalPadding = width < 360 ? 16 : 20;
  const available = Math.min(width, 1100) - horizontalPadding * 2 - gap * (columns - 1);
  const cardWidth = available / columns;
  const selectedDuration = DURATIONS.find((item) => item.key === duration) ?? DURATIONS[0];

  async function search() {
    setLoading(true);
    setError('');
    const context: RecommendationContext = {
      moods,
      maxRuntime: selectedDuration.maxRuntime,
      company,
      exploration,
    };
    try {
      const data = await getContextualRecommendations(context);
      if (!Array.isArray(data?.items)) throw new Error('Could not build your lineup.');
      setResult(data);
      void logContextualImpressions(data).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build your lineup.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (started.current || waitingForExploration) return;
    started.current = true;
    void search();
    // After initial defaults settle, later searches are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingForExploration]);

  async function sendFeedback(action: FeedbackAction) {
    if (!feedback || feedbackBusy) return;
    const { movie, lineup } = feedback;
    setFeedbackBusy(true);
    setFeedbackError('');
    try {
      await submitRecommendationFeedback(movie.id, action, {
        surface: 'mood-match',
        context: lineup.context,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setResult((current) => current?.requestId === lineup.requestId
        ? { ...current, items: current.items.filter((item) => item.id !== movie.id) }
        : current);
      setFeedback(null);
    } catch (error) {
      // Keep the sheet open so the action can be retried — and say why.
      setFeedbackError(
        error instanceof Error ? error.message : 'Could not save your feedback. Try again.',
      );
    } finally {
      setFeedbackBusy(false);
    }
  }

  function toggleMood(mood: string) {
    setMoods((current) => current.includes(mood)
      ? current.filter((item) => item !== mood)
      : current.length < 3 ? [...current, mood] : current);
  }

  const moodCapReached = moods.length >= 3;

  const dna = result?.tasteDna ?? recommendations?.tasteDna;

  return (
    <View style={styles.root}>
      <FlatList
        key={`for-you-${columns}`}
        style={styles.list}
        data={result?.items}
        numColumns={columns}
        keyExtractor={(item) => `movie:${item.id}`}
        contentContainerStyle={{
          paddingHorizontal: horizontalPadding,
          paddingTop: insets.top + spacing.sm,
          paddingBottom: insets.bottom + spacing.xxxl,
        }}
        columnWrapperStyle={columns > 1 ? { gap, alignItems: 'flex-start' } : undefined}
        ItemSeparatorComponent={GridRowSeparator}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.headerWrap}>
            <View style={styles.topBar}>
              <DiscoveryBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
            </View>

            <DiscoveryHeading
              eyebrow="Mood Match"
              title="What are you in the mood for?"
              body="Pick a feeling, how much time you have, and who is watching."
            />

            {dna ? (
              <View style={styles.dnaCard}>
                <View style={styles.dnaTop}>
                  <Ionicons name="finger-print-outline" size={15} color={colors.gold} />
                  <Text style={styles.dnaTitle}>Your taste profile</Text>
                  <Text style={styles.dnaConfidence}>
                    {Math.round(dna.confidence * 100)}% learned
                  </Text>
                </View>
                <Text style={styles.dnaSummary}>
                  {[
                    ...dna.genres.slice(0, 3).map((bar) => bar.label),
                    ...dna.emotions.slice(0, 2).map((bar) => bar.label),
                  ].join(' · ') || 'Build your profile to sharpen the match.'}
                </Text>
              </View>
            ) : null}

            <View style={styles.preferences}>
              <View style={styles.group}>
                <Text accessibilityRole="header" style={styles.groupLabel}>How do you want to feel?</Text>
                <Text accessibilityLiveRegion="polite" style={styles.moodHint}>
                  Pick up to 3 moods{moods.length ? ` · ${moods.length}/3 selected` : ''} — tap a selected mood to remove it.
                </Text>
                <View style={styles.chipWrap}>
                  {VIBES.map((mood) => {
                    const active = moods.includes(mood);
                    return (
                      <Chip
                        key={mood}
                        label={mood}
                        active={active}
                        disabled={moodCapReached && !active}
                        onPress={() => toggleMood(mood)}
                        style={styles.chip}
                      />
                    );
                  })}
                </View>
              </View>

              <View style={styles.group}>
                <Text accessibilityRole="header" style={styles.groupLabel}>How much time do you have?</Text>
                <View style={styles.chipWrap}>
                  {DURATIONS.map((item) => (
                    <Chip
                      key={item.key}
                      label={item.label}
                      active={duration === item.key}
                      onPress={() => setDuration(item.key)}
                      style={styles.chip}
                    />
                  ))}
                </View>
              </View>

              <View style={styles.group}>
                <Text accessibilityRole="header" style={styles.groupLabel}>Who are you watching with?</Text>
                <View style={styles.chipWrap}>
                  {COMPANIES.map((item) => (
                    <Chip
                      key={item.key ?? 'any'}
                      label={item.label}
                      active={company === item.key}
                      onPress={() => setCompany(item.key)}
                      style={styles.chip}
                    />
                  ))}
                </View>
              </View>

              <View style={styles.group}>
                <View style={styles.exploreHeader}>
                  <Text accessibilityRole="header" style={styles.groupLabel}>Discovery level</Text>
                  <Text accessibilityLiveRegion="polite" style={styles.exploreValue}>
                    {waitingForExploration ? 'Loading your preference…' : `${exploration}% new`}
                  </Text>
                </View>
                <View style={styles.chipWrap}>
                  {[0, 25, 50, 75, 100].map((value) => (
                    <Chip
                      key={value}
                      label={value === 0 ? 'Comfort' : value === 100 ? 'Surprise' : `${value}%`}
                      active={!waitingForExploration && exploration === value}
                      onPress={() => setExploration(value)}
                      style={styles.chip}
                    />
                  ))}
                </View>
              </View>

              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Show my matches"
                accessibilityState={{ busy: loading, disabled: loading }}
                haptic="light"
                disabled={loading}
                onPress={() => void search()}
                style={[discoveryStyles.action, styles.searchButton, loading && styles.searchButtonBusy]}>
                {loading ? <ActivityIndicator color={colors.ink} /> : <Ionicons name="sparkles" size={17} color={colors.ink} />}
                <Text style={discoveryStyles.actionText}>Show my matches</Text>
              </PressScale>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <View style={styles.errorBody}>
                  <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                  <View style={styles.errorContent}>
                    <Text accessibilityRole="header" style={styles.errorTitle}>Couldn’t load matches</Text>
                    <Text accessibilityLiveRegion="polite" style={discoveryStyles.body}>{error}</Text>
                  </View>
                </View>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Try again"
                  haptic="selection"
                  onPress={() => void search()}
                  containerStyle={styles.errorRetryWrap}
                  style={styles.errorRetry}>
                  <Text style={styles.errorRetryText}>Try again</Text>
                </PressScale>
              </View>
            ) : null}

            {result?.items?.length ? (
              <View style={styles.resultsHeader}>
                <Text style={discoveryStyles.eyebrow}>{loading || error ? 'Previous lineup' : 'The lineup'}</Text>
                <Text accessibilityRole="header" style={discoveryStyles.heading}>
                  {result.items.length} {result.items.length === 1 ? 'film' : 'films'} in this lineup
                </Text>
                <Text accessibilityLiveRegion="polite" style={styles.resultsHint}>
                  {loading ? 'Finding films for this mood…' : 'Tap ··· on a film to see more or less like it'}
                </Text>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <PosterCard
            movie={item}
            width={cardWidth}
            reason={item.reason}
            onFeedback={result ? () => setFeedback({ movie: item, lineup: result }) : undefined}
            onPress={() => router.push(`/movie/${item.id}`)}
          />
        )}
        ListEmptyComponent={
          loading ? (
            <View style={[styles.stateBox, styles.loadingBox]}>
              <ActivityIndicator color={colors.gold} />
              <Text accessibilityLiveRegion="polite" style={styles.stateText}>
                {waitingForExploration ? 'Loading your taste preferences…' : 'Finding films for this mood…'}
              </Text>
            </View>
          ) : error ? undefined : (
            <View style={styles.stateBox}>
              <EmptyState
                icon="film-outline"
                title="No matches for the last search"
                body="Try a different mood, a longer runtime or more discovery."
                compact
              />
            </View>
          )
        }
        ListFooterComponent={
          result?.items?.length ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Tune your taste profile"
              haptic="selection"
              hitSlop={6}
              onPress={() => router.push('/onboarding?edit=1')}
              style={styles.tuneLink}>
              <Ionicons name="options-outline" size={14} color={colors.gold} />
              <Text style={styles.tuneText}>Tune your taste profile</Text>
            </PressScale>
          ) : undefined
        }
      />

      <RecommendationFeedbackSheet
        movie={feedback?.movie ?? null}
        busy={feedbackBusy}
        error={feedbackError || undefined}
        onClose={() => { setFeedback(null); setFeedbackError(''); }}
        onSelect={(action) => void sendFeedback(action)}
      />
    </View>
  );
}

function GridRowSeparator() {
  return <View style={styles.gridRowGap} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  list: { width: '100%', maxWidth: 1100, alignSelf: 'center' },
  headerWrap: { gap: spacing.lg, paddingBottom: spacing.lg },
  topBar: { alignItems: 'flex-start' },
  gridRowGap: { height: spacing.lg },
  dnaCard: {
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.goldWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
    gap: spacing.xs,
  },
  dnaTop: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  dnaTitle: { flexGrow: 1, color: colors.text, fontFamily: fonts.semibold, fontSize: 14 },
  dnaConfidence: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 12 },
  dnaSummary: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  preferences: {
    gap: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  group: { gap: spacing.sm },
  groupLabel: { color: colors.text, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  moodHint: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 12, lineHeight: 18 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { minHeight: touchTarget },
  exploreHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm },
  exploreValue: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 12 },
  searchButton: { minHeight: 48, borderRadius: radius.md, paddingVertical: spacing.sm },
  searchButtonBusy: { opacity: 0.72 },
  errorBox: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.dangerTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.danger,
  },
  errorBody: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  errorContent: { flex: 1, minWidth: 0, gap: spacing.xs },
  errorTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 14 },
  errorRetryWrap: { alignSelf: 'flex-start' },
  errorRetry: {
    minHeight: touchTarget,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorRetryText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 12 },
  resultsHeader: { gap: spacing.xs, paddingTop: spacing.xs },
  resultsHint: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  stateBox: {
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  loadingBox: { alignItems: 'center', gap: spacing.sm, padding: spacing.xl },
  stateText: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  tuneLink: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
    paddingVertical: spacing.sm,
  },
  tuneText: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 13 },
});
