import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { Chip } from '@/components/ui/chip';
import { PressScale } from '@/components/ui/press-scale';
import { Reveal } from '@/components/ui/reveal';
import { ScoreBars } from '@/components/ui/score-bars';
import { VerdictPicker } from '@/components/ui/verdict-picker';
import { colors, fonts, posterUrl, radius, touchTarget } from '@/constants/tokens';
import { useApi, useDebouncedValue } from '@/hooks/use-api';
import { api } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { EmptyState } from '@/components/ui/empty-state';
import { useAuth } from '@/lib/auth-context';
import { releaseYear } from '@/lib/format';
import { useLibraryActions } from '@/lib/library-context';
import { readVerdict, type Verdict } from '@/lib/verdict';
import { readVibes, VIBES, type Vibe } from '@/lib/vibes';
import type { ReviewAuthor } from '@/types/movie';

const SCORE_WORDS = [
  'Unwatchable', 'Painful', 'Weak', 'Below par', 'Middling',
  'Decent', 'Good', 'Great', 'Superb', 'Masterpiece',
];

/** Local calendar day as YYYY-MM-DD, `daysAgo` days back. */
function localDay(daysAgo: number) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

type ReviewField = 'date' | 'people' | 'body';

function param(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function isValidWatchDate(value: string) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01') return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) {
    return false;
  }
  const latest = new Date(Date.now() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return value <= latest;
}

function readTagged(value: string): ReviewAuthor[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((person) => person && typeof person.id === 'string' && typeof person.username === 'string')
      .map((person) => ({
        id: person.id,
        username: person.username,
        displayName: person.displayName ?? person.username,
        avatarUrl: person.avatarUrl ?? null,
      }))
      .slice(0, 10);
  } catch {
    return [];
  }
}

export default function WriteReviewScreen() {
  const params = useLocalSearchParams();
  const { user, isLoading: authLoading } = useAuth();
  const { refresh: refreshLibrary } = useLibraryActions();

  const movieId = Number(param(params.movieId));
  const title = param(params.title);
  const posterPath = param(params.posterPath);
  const releaseDate = param(params.releaseDate);
  const initialWatchedOn = param(params.watchedOn);
  const initialBody = param(params.initialBody);
  const initialRating = Number(param(params.rating)) || 0;
  const genres = [...new Set(param(params.genres)
    .split('|')
    .map((genre) => genre.trim())
    .filter(Boolean))].slice(0, 8);

  const [rating, setRating] = useState(initialRating);
  const [focusedField, setFocusedField] = useState<ReviewField | null>(null);
  const [watchDate, setWatchDate] = useState(initialWatchedOn);
  const [body, setBody] = useState(initialBody);
  const [initialGenreRatings] = useState<Record<string, number>>(() => {
    try {
      const parsed = JSON.parse(param(params.genreRatings) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const [genreRatings, setGenreRatings] = useState(initialGenreRatings);
  const [publishing, setPublishing] = useState(false);
  const [finished, setFinished] = useState(false);
  const confirmingDiscard = useRef(false);
  const [publishError, setPublishError] = useState('');
  const [initialVibes] = useState<Vibe[]>(() => readVibes(param(params.vibes).split('|')));
  const [vibes, setVibes] = useState(initialVibes);
  const [initialVerdict] = useState<Verdict | null>(() => readVerdict(param(params.verdict)));
  const [verdict, setVerdict] = useState(initialVerdict);
  const [initialTagged] = useState<ReviewAuthor[]>(() => readTagged(param(params.tagged)));
  const [tagged, setTagged] = useState(initialTagged);
  const [tagQuery, setTagQuery] = useState('');
  const tagTerm = tagQuery.trim();
  const debouncedTagTerm = useDebouncedValue(tagTerm, 250);
  const hasTagSearch = tagTerm.length >= 2;
  const tagSearch = useApi<{ users: ReviewAuthor[] }>(
    hasTagSearch && tagTerm === debouncedTagTerm
      ? `/api/users/search?query=${encodeURIComponent(debouncedTagTerm)}`
      : null
  );
  const tagSearching = hasTagSearch && (tagTerm !== debouncedTagTerm || tagSearch.isLoading);

  const isDirty =
    rating !== initialRating ||
    watchDate.trim() !== initialWatchedOn.trim() ||
    body.trim() !== initialBody.trim() ||
    JSON.stringify(genreRatings) !== JSON.stringify(initialGenreRatings) ||
    JSON.stringify(vibes) !== JSON.stringify(initialVibes) ||
    verdict !== initialVerdict ||
    JSON.stringify(tagged.map((person) => person.id)) !==
      JSON.stringify(initialTagged.map((person) => person.id));

  const disableRemovalPrevention = usePreventRemove(!finished && (isDirty || publishing), async ({ repeat }) => {
    if (publishing || confirmingDiscard.current) return;
    confirmingDiscard.current = true;
    try {
      const confirmed = await confirmAction({
        title: initialBody ? 'Discard changes?' : 'Discard review?',
        message: 'Your draft will be lost.',
        confirmLabel: 'Discard',
        destructive: true,
      });
      if (confirmed) {
        setFinished(true);
        repeat();
      }
    } finally {
      confirmingDiscard.current = false;
    }
  });

  const poster = posterUrl(posterPath || null, 'w342');
  const today = localDay(0);
  const yesterday = localDay(1);
  const trimmedWatchDate = watchDate.trim();
  const watchDateValid = isValidWatchDate(trimmedWatchDate);
  const canPublish = Number.isInteger(movieId) && movieId > 0 && !!title &&
    Number.isInteger(rating) && rating >= 1 && rating <= 10 && body.trim().length >= 10 &&
    watchDateValid && !publishing && !authLoading;

  function toggleVerdict(next: Verdict) {
    setVerdict((current) => (current === next ? null : next));
  }

  function addTag(person: ReviewAuthor) {
    if (tagged.some((item) => item.id === person.id) || tagged.length >= 10) return;
    void Haptics.selectionAsync();
    setTagged((current) => [...current, person]);
    setTagQuery('');
  }

  function removeTag(id: string) {
    void Haptics.selectionAsync();
    setTagged((current) => current.filter((person) => person.id !== id));
  }

  async function publish() {
    if (!canPublish) return;
    if (!user) {
      router.push('/sign-in');
      return;
    }
    setPublishing(true);
    setPublishError('');

    try {
      await api('/api/reviews', {
        method: 'POST',
        body: {
          movieId,
          mediaType: params.mediaType === 'tv' ? 'tv' : 'movie',
          title,
          posterPath: posterPath || null,
          releaseDate: releaseDate || null,
          rating,
          body: body.trim(),
          watchedOn: trimmedWatchDate || undefined,
          genreRatings,
          vibes,
          verdict,
          taggedUserIds: tagged.map((person) => person.id),
        },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void refreshLibrary();
      setFinished(true);
      disableRemovalPrevention();
      router.back();
    } catch (error) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      // Inline error (Alert.alert is a no-op on web, so failures vanished).
      setPublishError(
        `Could not publish: ${error instanceof Error ? error.message : 'Try again in a moment.'}`,
      );
    } finally {
      setPublishing(false);
    }
  }

  const visibleResults = tagSearch.data?.users.filter(
    (person) => !tagged.some((item) => item.id === person.id)
  );
  const vibeCapReached = vibes.length >= 3;

  if (!Number.isInteger(movieId) || movieId <= 0 || !title) {
    return (
      <View style={styles.root}>
        <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
          <EmptyState
            icon="create-outline"
            title="No title selected"
            body="Open a review from a film or series page so we know what you’re reviewing."
            actionLabel="Go back"
            onAction={() => router.back()}
          />
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {poster ? (
        <View pointerEvents="none" style={styles.glow}>
          <Image source={{ uri: poster }} style={styles.glowArt} contentFit="cover" blurRadius={40} />
          <LinearGradient
            colors={['rgba(12,12,13,0.46)', 'rgba(12,12,13,0.74)', colors.ink]}
            locations={[0, 0.5, 1]}
            style={StyleSheet.absoluteFill}
          />
        </View>
      ) : null}
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.safe}>
          <View style={styles.header}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={isDirty ? 'Close and discard draft' : 'Close'}
              haptic="selection"
              hitSlop={4}
              onPress={() => router.back()}
              disabled={publishing}
              style={styles.close}>
              <Ionicons name="close" size={19} color={colors.text} />
            </PressScale>
            <Text accessibilityRole="header" style={styles.headerTitle}>
              {initialBody ? 'Edit review' : 'New review'}
            </Text>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Publish review"
              accessibilityState={{ busy: publishing, disabled: !canPublish }}
              haptic="light"
              hitSlop={4}
              onPress={() => void publish()}
              disabled={!canPublish}
              style={[
                styles.publishTop,
                !canPublish && styles.publishTopDisabled,
              ]}>
              {publishing ? (
                <ActivityIndicator size="small" color={colors.ink} />
              ) : (
                <Text style={[styles.publishTopText, !canPublish && styles.publishTopTextDisabled]}>
                  Publish
                </Text>
              )}
            </PressScale>
          </View>

          {publishError ? (
            <Reveal
              from="up"
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={styles.publishErrorWrap}>
              <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
              <Text style={styles.publishError}>{publishError}</Text>
            </Reveal>
          ) : null}

          <KeyboardAwareScrollView
            style={styles.safe}
            bottomOffset={24}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.movie}>
              {poster ? (
                <Image source={{ uri: poster }} style={styles.poster} contentFit="cover" transition={200} />
              ) : (
                <View style={[styles.poster, styles.posterFallback]}>
                  <Ionicons name="film-outline" size={22} color={colors.textFaint} />
                </View>
              )}
              <View style={styles.movieText}>
                <Text style={styles.movieTitle} numberOfLines={3}>{title}</Text>
                {releaseDate ? <Text style={styles.hint}>{releaseYear(releaseDate)}</Text> : null}
              </View>
            </View>

            <View style={styles.section}>
              <View accessible accessibilityLiveRegion="polite" style={styles.scoreRow}>
                <Text maxFontSizeMultiplier={1.2} style={[styles.score, !rating && styles.scoreEmpty]}>
                  {rating || '–'}
                </Text>
                <View style={styles.scoreCopy}>
                  <Text style={styles.scoreWord}>{rating ? SCORE_WORDS[rating - 1] : 'Your rating'}</Text>
                  <Text style={styles.hint}>{rating ? 'out of 10' : 'Tap or drag across the bars'}</Text>
                </View>
              </View>
              <ScoreBars
                value={rating || undefined}
                onChange={setRating}
                labelFor={(score) => `Rate ${score} out of 10`}
              />
            </View>

            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Your verdict</Text>
              <VerdictPicker value={verdict} onSelect={toggleVerdict} labelFor={(label) => `${label} verdict`} />
            </View>

            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Your review</Text>
              <View style={[styles.field, styles.bodyField, focusedField === 'body' && styles.fieldFocused]}>
                <TextInput
                  accessibilityLabel="Review body"
                  value={body}
                  onChangeText={setBody}
                  onFocus={() => setFocusedField('body')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="What stayed with you? A scene, a performance, the ending…"
                  placeholderTextColor={colors.textFaint}
                  selectionColor={colors.gold}
                  multiline
                  maxLength={5000}
                  style={styles.input}
                />
                <View style={styles.inputFooter}>
                  <Text style={styles.hint}>
                    {body.trim().length < 10
                      ? `${10 - body.trim().length} more ${body.trim().length === 9 ? 'character' : 'characters'} to publish`
                      : ''}
                  </Text>
                  <Text style={[styles.hint, styles.counter]}>{body.length}/5000</Text>
                </View>
              </View>
            </View>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>How did it feel?</Text>
                <Text style={styles.hint}>{vibes.length ? `${vibes.length} of 3` : 'Pick up to 3'}</Text>
              </View>
              <View style={styles.moodRow}>
                {VIBES.map((vibe) => {
                  const active = vibes.includes(vibe);
                  const capped = vibeCapReached && !active;
                  return (
                    <Chip
                      key={vibe}
                      label={vibe}
                      active={active}
                      disabled={capped}
                      haptic={!capped}
                      onPress={() => setVibes((current) => current.includes(vibe)
                        ? current.filter((item) => item !== vibe)
                        : current.length < 3 ? [...current, vibe] : current)}
                    />
                  );
                })}
              </View>
            </View>

            {genres.length ? (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>Rate the craft</Text>
                  <Text style={styles.hint}>Optional</Text>
                </View>
                <View>
                  {genres.map((genre) => (
                    <View key={genre} style={styles.craftRow}>
                      <Text style={styles.craftLabel} numberOfLines={1}>{genre}</Text>
                      <View style={styles.craftBars}>
                        <ScoreBars
                          compact
                          value={genreRatings[genre]}
                          onChange={(value) =>
                            setGenreRatings((previous) => ({ ...previous, [genre]: value }))
                          }
                          labelFor={(score) => `${genre} ${score} out of 10`}
                        />
                      </View>
                      <Text style={[styles.craftValue, !genreRatings[genre] && styles.craftValueEmpty]}>
                        {genreRatings[genre] ?? '–'}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>When did you watch it?</Text>
                <Text style={styles.hint}>Optional</Text>
              </View>
              <View style={styles.dateRow}>
                <Chip label="Today" active={!trimmedWatchDate || trimmedWatchDate === today} onPress={() => setWatchDate(today)} />
                <Chip label="Yesterday" active={trimmedWatchDate === yesterday} onPress={() => setWatchDate(yesterday)} />
                <View style={[
                  styles.field, styles.dateField,
                  focusedField === 'date' && styles.fieldFocused,
                  !watchDateValid && styles.fieldInvalid,
                ]}>
                  <Ionicons name="calendar-outline" size={16} color={colors.textSecondary} />
                  <TextInput
                    accessibilityLabel="Watch date"
                    value={watchDate}
                    onChangeText={setWatchDate}
                    onFocus={() => setFocusedField('date')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={colors.textFaint}
                    selectionColor={colors.gold}
                    style={styles.lineInput}
                    maxLength={10}
                    autoCorrect={false}
                    returnKeyType="done"
                  />
                </View>
              </View>
              {watchDateValid ? null : (
                <Text accessibilityLiveRegion="polite" style={[styles.hint, styles.hintError]}>
                  Use a valid date in YYYY-MM-DD format, no later than today.
                </Text>
              )}
            </View>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Watched with</Text>
                <Text style={styles.hint}>Optional</Text>
              </View>
              <Text style={styles.hint}>
                They’ll get it in their watched list and a nudge to review it too.
              </Text>

              {tagged.length ? (
                <View style={styles.taggedRow}>
                  {tagged.map((person) => (
                    <PressScale
                      key={person.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${person.displayName}`}
                      onPress={() => removeTag(person.id)}
                      style={styles.taggedChip}>
                      <Avatar
                        name={person.displayName}
                        uri={person.avatarUrl}
                        seed={person.id}
                        size={26}
                      />
                      <Text style={styles.taggedName} numberOfLines={1}>
                        {person.displayName}
                      </Text>
                      <Ionicons name="close" size={14} color={colors.textFaint} />
                    </PressScale>
                  ))}
                </View>
              ) : null}

              <View style={[styles.field, styles.lineField, focusedField === 'people' && styles.fieldFocused]}>
                <Ionicons name="search" size={16} color={colors.textSecondary} />
                <TextInput
                  accessibilityLabel="Search people to tag"
                  value={tagQuery}
                  onChangeText={setTagQuery}
                  onFocus={() => setFocusedField('people')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="Name or @username"
                  placeholderTextColor={colors.textFaint}
                  selectionColor={colors.gold}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.lineInput}
                />
                {tagSearching ? <ActivityIndicator size="small" color={colors.gold} /> : null}
              </View>

              {visibleResults?.length ? (
                <View style={styles.tagResults}>
                  {visibleResults.map((person) => (
                    <PressScale
                      key={person.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Tag ${person.displayName}`}
                      onPress={() => addTag(person)}
                      style={styles.tagResult}>
                      <Avatar
                        name={person.displayName}
                        uri={person.avatarUrl}
                        seed={person.id}
                        size={36}
                      />
                      <View style={styles.tagResultText}>
                        <Text style={styles.tagResultName} numberOfLines={1}>
                          {person.displayName}
                        </Text>
                        <Text style={styles.tagResultHandle} numberOfLines={1}>
                          @{person.username}
                        </Text>
                      </View>
                      <Ionicons name="add-circle-outline" size={24} color={colors.gold} />
                    </PressScale>
                  ))}
                </View>
              ) : !tagSearching && tagSearch.error ? (
                <Text accessibilityLiveRegion="polite" style={[styles.hint, styles.hintError]}>
                  Couldn’t search for people. {tagSearch.error}
                </Text>
              ) : !tagSearching && tagSearch.data?.users.length === 0 ? (
                <Text style={styles.hint}>No people found for that name.</Text>
              ) : tagged.length >= 10 ? (
                <Text style={styles.hint}>You can tag up to 10 people.</Text>
              ) : null}
            </View>

            <Text style={styles.note}>Reviews appear on your profile. Be honest, be kind.</Text>
          </KeyboardAwareScrollView>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  safe: { flex: 1 },
  glow: { position: 'absolute', top: 0, left: 0, right: 0, height: 460, overflow: 'hidden' },
  // Oversized so the blur's faded edges fall outside the glow.
  glowArt: { position: 'absolute', top: -60, bottom: -60, left: -60, right: -60 },
  header: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  close: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(12,12,13,0.40)',
  },
  headerTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
  publishTop: {
    minWidth: 92,
    minHeight: touchTarget,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  publishTopDisabled: { backgroundColor: 'rgba(250,243,233,0.12)' },
  publishTopText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14 },
  publishTopTextDisabled: { color: colors.textSecondary },
  publishErrorWrap: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  publishError: { flex: 1, color: colors.danger, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  content: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 48,
    gap: 40,
  },
  movie: { flexDirection: 'row', alignItems: 'flex-end', gap: 18 },
  poster: { width: 92, height: 138, borderRadius: radius.lg, backgroundColor: colors.panelRaised },
  posterFallback: { alignItems: 'center', justifyContent: 'center' },
  movieText: { flex: 1, minWidth: 0, gap: 4, paddingBottom: 4 },
  movieTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 36, lineHeight: 40, letterSpacing: -0.4 },
  section: { gap: 16 },
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12 },
  sectionTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 26, lineHeight: 31 },
  hint: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  hintError: { color: colors.danger },
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  score: {
    minWidth: 48,
    color: colors.gold,
    fontFamily: fonts.display,
    fontSize: 88,
    lineHeight: 92,
    letterSpacing: -2,
    includeFontPadding: false,
  },
  scoreEmpty: { color: colors.textFaint },
  scoreCopy: { flex: 1, minWidth: 0, gap: 2 },
  scoreWord: { color: colors.text, fontFamily: fonts.display, fontSize: 28, lineHeight: 32 },
  field: {
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: 'transparent',
    backgroundColor: colors.panel,
  },
  fieldFocused: { borderColor: colors.gold },
  fieldInvalid: { borderColor: colors.danger },
  bodyField: { borderRadius: 20, padding: 18, gap: 8 },
  input: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 17,
    lineHeight: 27,
    minHeight: 168,
    padding: 0,
    textAlignVertical: 'top',
    // The field border shows focus instead.
    outlineStyle: 'solid', outlineWidth: 0,
  },
  inputFooter: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  counter: { color: colors.textFaint, fontVariant: ['tabular-nums'] },
  lineField: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 18 },
  lineInput: { flex: 1, minWidth: 0, color: colors.text, fontFamily: fonts.body, fontSize: 16, paddingVertical: 0, outlineStyle: 'solid', outlineWidth: 0 },
  moodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  craftRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  craftLabel: { width: 84, color: colors.text, fontFamily: fonts.medium, fontSize: 14 },
  craftBars: { flex: 1, minWidth: 0 },
  craftValue: {
    minWidth: 24,
    color: colors.gold,
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 28,
    textAlign: 'right',
  },
  craftValueEmpty: { color: colors.textFaint },
  dateRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  dateField: {
    flexGrow: 1,
    flexBasis: 150,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: touchTarget,
    paddingHorizontal: 14,
  },
  taggedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  taggedChip: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 8,
    paddingRight: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.panelRaised,
  },
  taggedName: { maxWidth: 160, color: colors.text, fontFamily: fonts.medium, fontSize: 14 },
  tagResults: { gap: 2 },
  tagResult: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  tagResultText: { flex: 1, minWidth: 0, gap: 1 },
  tagResultName: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
  tagResultHandle: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13 },
  note: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
});
