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
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PosterCard } from '@/components/ui/poster-card';
import { PressScale } from '@/components/ui/press-scale';
import { RecommendationFeedbackSheet } from '@/components/ui/recommendation-feedback-sheet';
import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { useAccountData } from '@/lib/account-data';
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
  const { width } = useWindowDimensions();
  const { recommendations } = useAccountData();
  const [moods, setMoods] = useState<string[]>([]);
  const [duration, setDuration] = useState('any');
  const [company, setCompany] = useState<RecommendationCompany | null>('solo');
  const [exploration, setExploration] = useState(
    recommendations?.taste?.discoveryLevel ?? 25
  );
  const [result, setResult] = useState<ContextualRecommendation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedbackMovie, setFeedbackMovie] = useState<RecommendationMovie | null>(null);
  const [feedbackError, setFeedbackError] = useState('');
  const explorationTouched = useRef(false);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const started = useRef(false);

  const columns = width > 1000 ? 5 : width > 700 ? 4 : width < 360 ? 2 : 3;
  const gap = 12;
  const available = Math.min(width, 1100) - 40 - gap * (columns - 1);
  const cardWidth = Math.max(72, available / columns);
  const selectedDuration = DURATIONS.find((item) => item.key === duration) ?? DURATIONS[0];

  async function search(next?: Partial<RecommendationContext>) {
    setLoading(true);
    setError('');
    const context: RecommendationContext = {
      moods: next?.moods ?? moods,
      maxRuntime: next?.maxRuntime ?? selectedDuration.maxRuntime,
      company: next?.company ?? company,
      exploration: next?.exploration ?? exploration,
    };
    try {
      const raw = await getContextualRecommendations(context);
      // The API cast in lib/api does not validate shapes; never let a
      // malformed payload crash the screen (items may be missing).
      const data = { ...raw, items: Array.isArray(raw?.items) ? raw.items : [] };
      setResult(data);
      void logContextualImpressions(data).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build your lineup.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void search();
    // First lineup uses the defaults above; later changes are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cold entry: account data arrives after mount; adopt the saved discovery
  // level until the user touches the control themselves.
  const savedDiscoveryLevel = recommendations?.taste?.discoveryLevel;
  useEffect(() => {
    if (!explorationTouched.current && typeof savedDiscoveryLevel === 'number') {
      setExploration(savedDiscoveryLevel);
    }
  }, [savedDiscoveryLevel]);

  async function sendFeedback(action: FeedbackAction) {
    if (!feedbackMovie || feedbackBusy) return;
    setFeedbackBusy(true);
    setFeedbackError('');
    try {
      await submitRecommendationFeedback(feedbackMovie.id, action, {
        surface: 'mood-match',
        context: { moods, company, exploration, maxRuntime: selectedDuration.maxRuntime },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setResult((current) => current
        ? { ...current, items: current.items.filter((movie) => movie.id !== feedbackMovie.id) }
        : current);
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

  function toggleMood(mood: string) {
    void Haptics.selectionAsync();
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
        data={result?.items ?? []}
        numColumns={columns}
        keyExtractor={(item) => `movie:${item.id}`}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 48 },
        ]}
        columnWrapperStyle={columns > 1 ? { gap } : undefined}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.headerWrap}>
            <View style={styles.topBar}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Go back"
                haptic="selection"
                hitSlop={4}
                onPress={() => router.canGoBack() ? router.back() : router.replace('/')}
                style={styles.back}>
                <Ionicons name="arrow-back" size={19} color={colors.text} />
              </PressScale>
              <Text style={styles.topTitle}>Mood Match</Text>
              <View style={styles.backPlaceholder} />
            </View>

            <View style={styles.heading}>
              <Text accessibilityRole="header" style={styles.title}>What are you{'\n'}in the mood for?</Text>
              <Text style={styles.subtitle}>
                Pick a feeling, how much time you have, and who is watching.
              </Text>
            </View>

            {dna ? (
              <View style={styles.dnaCard}>
                <View style={styles.dnaTop}>
                  <Ionicons name="finger-print-outline" size={15} color={colors.gold} />
                  <Text style={styles.dnaTitle}>Your taste profile</Text>
                  <Text style={styles.dnaConfidence}>
                    {Math.round(dna.confidence * 100)}% learned
                  </Text>
                </View>
                <Text style={styles.dnaSummary} numberOfLines={2}>
                  {[
                    ...dna.genres.slice(0, 3).map((bar) => bar.label),
                    ...dna.emotions.slice(0, 2).map((bar) => bar.label),
                  ].join(' · ') || 'Build your profile to sharpen the match.'}
                </Text>
              </View>
            ) : null}

            <Text style={styles.groupLabel}>HOW DO YOU WANT TO FEEL?</Text>
              <Text style={styles.moodHint}>
                Pick up to 3 moods{moods.length ? ` · ${moods.length}/3 selected` : ''} — tap a selected mood to remove it.
              </Text>
            <View style={styles.chipWrap}>
              {VIBES.map((mood) => {
                const active = moods.includes(mood);
                const capped = moodCapReached && !active;
                return (
                  <PressScale
                    key={mood}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active, disabled: capped }}
                    hitSlop={6}
                    disabled={capped}
                    onPress={() => toggleMood(mood)}
                    style={[styles.chip, active && styles.chipActive, capped && styles.chipDisabled]}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{mood}</Text>
                  </PressScale>
                );
              })}
            </View>

            <Text style={styles.groupLabel}>HOW MUCH TIME DO YOU HAVE?</Text>
            <View style={styles.chipWrap}>
              {DURATIONS.map((item) => {
                const active = duration === item.key;
                return (
                  <PressScale
                    key={item.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    hitSlop={6}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setDuration(item.key);
                    }}
                    style={[styles.chip, active && styles.chipActive]}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{item.label}</Text>
                  </PressScale>
                );
              })}
            </View>

            <Text style={styles.groupLabel}>WHO ARE YOU WATCHING WITH?</Text>
            <View style={styles.chipWrap}>
              {COMPANIES.map((item) => {
                const active = company === item.key;
                return (
                  <PressScale
                    key={item.key ?? 'any'}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    hitSlop={6}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setCompany(item.key);
                    }}
                    style={[styles.chip, active && styles.chipActive]}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{item.label}</Text>
                  </PressScale>
                );
              })}
            </View>

            <View style={styles.exploreHeader}>
              <Text style={styles.groupLabel}>DISCOVERY LEVEL</Text>
              <Text style={styles.exploreValue}>{exploration}% new</Text>
            </View>
            <View style={styles.exploreRow}>
              {[0, 25, 50, 75, 100].map((value) => {
                const active = exploration === value;
                return (
                  <PressScale
                    key={value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    hitSlop={6}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      explorationTouched.current = true;
                      setExploration(value);
                    }}
                    containerStyle={styles.exploreChipWrap}
                    style={[styles.exploreChip, active && styles.exploreChipActive]}>
                    <Text style={[styles.exploreChipText, active && styles.chipTextActive]}>
                      {value === 0 ? 'Comfort' : value === 100 ? 'Surprise' : `${value}%`}
                    </Text>
                  </PressScale>
                );
              })}
            </View>

            <PressScale
              accessibilityRole="button"
              accessibilityState={{ busy: loading, disabled: loading }}
              haptic="light"
              disabled={loading}
              onPress={() => void search()}
              style={[
                styles.searchButton,
                loading && styles.searchButtonBusy,
              ]}>
              {loading ? (
                <ActivityIndicator color={colors.ink} />
              ) : (
                <>
                  <Ionicons name="sparkles" size={17} color={colors.ink} />
                  <Text style={styles.searchButtonText}>Show my matches</Text>
                </>
              )}
            </PressScale>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
                <Text accessibilityLiveRegion="polite" style={styles.errorText}>{error}</Text>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Try again"
                  haptic="selection"
                  hitSlop={6}
                  onPress={() => void search()}
                  style={styles.errorRetry}>
                  <Text style={styles.errorRetryText}>Try again</Text>
                </PressScale>
              </View>
            ) : null}

            {result?.items?.length ? (
              <View style={styles.resultsHeader}>
                <Text style={styles.resultsTitle}>
                  {result.items.length} {result.items.length === 1 ? 'film' : 'films'} for this mood
                </Text>
                <Text style={styles.resultsHint}>Tap ··· on a film to see more or less like it</Text>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <PosterCard
            movie={item}
            width={cardWidth}
            reason={item.reason}
            onFeedback={() => setFeedbackMovie(item)}
            onPress={() => router.push(`/movie/${item.id}`)}
          />
        )}
        ListEmptyComponent={
          loading ? (
            <View style={styles.stateBox}>
              <ActivityIndicator color={colors.gold} />
              <Text style={styles.stateText}>Finding films for this mood…</Text>
            </View>
          ) : error ? undefined : (
            <View style={styles.stateBox}>
              <Ionicons name="film-outline" size={22} color={colors.gold} />
              <Text style={styles.stateTitle}>No matches yet</Text>
              <Text style={styles.stateText}>
                Try a different mood, a longer runtime or more discovery.
              </Text>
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
        movie={feedbackMovie}
        busy={feedbackBusy}
        error={feedbackError || undefined}
        onClose={() => { setFeedbackMovie(null); setFeedbackError(''); }}
        onSelect={(action) => void sendFeedback(action)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingHorizontal: 20 },
  headerWrap: { gap: 10, paddingBottom: 16 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  backPlaceholder: { width: 38 },
  topTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 1.6,
  },
  heading: { gap: 6, marginTop: spacing.xs },
  moodHint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 31,
    letterSpacing: -0.2,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    maxWidth: 420,
  },
  dnaCard: {
    padding: 11,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: 5,
  },
  dnaTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dnaTitle: {
    flex: 1,
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 1.2,
  },
  dnaConfidence: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10,
  },
  dnaSummary: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 17,
  },
  groupLabel: {
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 1.3,
    marginTop: 2,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  chipDisabled: { opacity: 0.4 },
  chipText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  chipTextActive: {
    color: colors.ink,
    fontFamily: fonts.bold,
  },
  exploreHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  exploreValue: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 10,
  },
  exploreRow: { flexDirection: 'row', gap: 7 },
  exploreChipWrap: { flex: 1 },
  exploreChip: {
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  exploreChipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  exploreChipText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10,
  },
  searchButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
    marginTop: 4,
  },
  searchButtonBusy: { opacity: 0.75 },
  searchButtonText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 13.5,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.dangerTint,
  },
  errorRetry: {
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorRetryText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 11,
  },
  errorText: {
    flex: 1,
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  resultsTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  resultsHint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10,
  },
  stateBox: {
    paddingVertical: 54,
    alignItems: 'center',
    gap: 8,
  },
  stateTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  stateText: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    textAlign: 'center',
    maxWidth: 280,
  },
  tuneLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
  },
  tuneText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 11,
  },
  ctaPressed: { opacity: 0.86, transform: [{ scale: 0.995 }] },
  pressed: { opacity: 0.75 },
});
