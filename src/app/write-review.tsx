import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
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
import { RatingBar } from '@/components/ui/rating';
import { colors, fonts, posterUrl, radius, spacing } from '@/constants/tokens';
import { api } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { EmptyState } from '@/components/ui/empty-state';
import { useAuth } from '@/lib/auth-context';
import { releaseYear } from '@/lib/format';
import { useLibrary } from '@/lib/library-context';
import { readVerdict, VERDICTS, type Verdict } from '@/lib/verdict';
import { readVibes, VIBES, type Vibe } from '@/lib/vibes';
import type { ReviewAuthor } from '@/types/movie';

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
  const { user } = useAuth();
  const { refresh: refreshLibrary } = useLibrary();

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
  const [tagResults, setTagResults] = useState<ReviewAuthor[]>([]);
  const [tagSearching, setTagSearching] = useState(false);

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

  const poster = posterUrl(posterPath || null, 'w185');
  const trimmedWatchDate = watchDate.trim();
  const watchDateValid = isValidWatchDate(trimmedWatchDate);
  const canPublish = Number.isInteger(movieId) && movieId > 0 && !!title &&
    Number.isInteger(rating) && rating >= 1 && rating <= 10 && body.trim().length >= 10 &&
    watchDateValid && !publishing;

  useEffect(() => {
    const query = tagQuery.trim();
    if (query.length < 2) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      void api<{ users: ReviewAuthor[] }>(`/api/users/search?query=${encodeURIComponent(query)}`)
        .then((result) => {
          if (!cancelled) setTagResults(result.users);
        })
        .catch(() => {
          if (!cancelled) setTagResults([]);
        })
        .finally(() => {
          if (!cancelled) setTagSearching(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tagQuery]);

  function changeTagQuery(value: string) {
    setTagQuery(value);
    if (value.trim().length < 2) {
      setTagResults([]);
      setTagSearching(false);
    } else {
      setTagSearching(true);
    }
  }

  function toggleVerdict(next: Verdict) {
    void Haptics.selectionAsync();
    setVerdict((current) => (current === next ? null : next));
  }

  function addTag(person: ReviewAuthor) {
    if (tagged.some((item) => item.id === person.id) || tagged.length >= 10) return;
    void Haptics.selectionAsync();
    setTagged((current) => [...current, person]);
    setTagQuery('');
    setTagResults([]);
    setTagSearching(false);
  }

  function removeTag(id: string) {
    void Haptics.selectionAsync();
    setTagged((current) => current.filter((person) => person.id !== id));
  }

  async function publish() {
    if (!user) {
      router.push('/sign-in');
      return;
    }
    if (!canPublish) return;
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

  const visibleResults = tagResults.filter(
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
            <View
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={styles.publishErrorWrap}>
              <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
              <Text style={styles.publishError}>{publishError}</Text>
            </View>
          ) : null}

          <KeyboardAwareScrollView
            style={styles.safe}
            bottomOffset={16}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.movieCard}>
              {poster ? (
                <Image
                  source={{ uri: poster }}
                  style={styles.poster}
                  contentFit="cover"
                  transition={200}
                />
              ) : (
                <View style={[styles.poster, styles.posterFallback]}>
                  <Ionicons name="film-outline" size={20} color={colors.textFaint} />
                </View>
              )}
              <View style={styles.movieText}>
                <Text style={styles.eyebrow}>Your cinema diary</Text>
                <Text style={styles.movieTitle} numberOfLines={2}>
                  {title || 'This film'}
                </Text>
                {releaseDate ? (
                  <Text style={styles.movieMeta}>{releaseYear(releaseDate)}</Text>
                ) : null}
              </View>
            </View>

            <RatingBar value={rating >= 1 ? rating : null} onChange={setRating} />

            <View style={[styles.inputWrap, focusedField === 'body' && styles.fieldFocused]}>
              <Text accessibilityRole="header" style={styles.craftTitle}>Your review</Text>
              <TextInput
                accessibilityLabel="Review body"
                value={body}
                onChangeText={setBody}
                onFocus={() => setFocusedField('body')}
                onBlur={() => setFocusedField(null)}
                placeholder="What stayed with you? Was it the performances, a scene, the ending…"
                placeholderTextColor={colors.textFaint}
                selectionColor={colors.gold}
                multiline
                maxLength={5000}
                style={styles.input}
              />
              <View style={styles.inputFooter}>
                <Text style={styles.helper}>
                  {body.trim().length < 10
                    ? `${Math.max(0, 10 - body.trim().length)} more characters`
                    : 'Ready when you are'}
                </Text>
                <Text style={styles.counter}>{body.length}/5000</Text>
              </View>
            </View>

            <View style={styles.craftCard}>
              <View style={styles.craftHeader}>
                <Text style={styles.craftTitle}>Watch date</Text>
                <Text style={styles.craftHint}>Optional</Text>
              </View>
              <View style={[
                styles.dateRow,
                focusedField === 'date' && styles.fieldFocused,
                !watchDateValid && styles.dateRowInvalid,
              ]}>
                <Ionicons name="calendar-outline" size={16} color={colors.textFaint} />
                <TextInput
                  accessibilityLabel="Watch date"
                  value={watchDate}
                  onChangeText={setWatchDate}
                  onFocus={() => setFocusedField('date')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="Today · YYYY-MM-DD"
                  placeholderTextColor={colors.textFaint}
                  selectionColor={colors.gold}
                  style={styles.dateInput}
                  maxLength={10}
                  autoCorrect={false}
                  returnKeyType="done"
                />
              </View>
              <Text style={[styles.hint, !watchDateValid && styles.hintError]}>
                {watchDateValid
                  ? 'Leave blank to use today’s date.'
                  : 'Use a valid date in YYYY-MM-DD format, no later than today.'}
              </Text>
            </View>

            <View style={styles.craftCard}>
              <Text style={styles.craftTitle}>Your verdict</Text>
              <Text style={styles.hint}>One tap — how would you sum it up?</Text>
              <View style={styles.verdictRow}>
                {VERDICTS.map((item) => {
                  const active = verdict === item.id;
                  return (
                    <PressScale
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`${item.label} verdict`}
                      onPress={() => toggleVerdict(item.id)}
                      style={[
                        styles.verdictChip,
                        active && styles.verdictChipActive,
                      ]}>
                      <Ionicons
                        name={item.icon}
                        size={14}
                        color={active ? colors.ink : colors.textSecondary}
                      />
                      <Text style={[styles.verdictLabel, active && styles.verdictLabelActive]}>
                        {item.label}
                      </Text>
                    </PressScale>
                  );
                })}
              </View>
            </View>

            <View style={styles.craftCard}>
              <Text style={styles.craftTitle}>How did it feel?</Text>
              <Text style={styles.hint}>Pick up to three vibes for your review. {vibes.length}/3 selected.</Text>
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
              <View style={styles.craftCard}>
                <View style={styles.craftHeader}>
                  <Text style={styles.craftTitle}>Rate the craft</Text>
                  <Text style={styles.craftHint}>Out of 10</Text>
                </View>
                {genres.map((genre) => (
                  <GenreRatingRow
                    key={genre}
                    label={genre}
                    value={genreRatings[genre]}
                    onChange={(value) =>
                      setGenreRatings((previous) => ({ ...previous, [genre]: value }))
                    }
                  />
                ))}
              </View>
            ) : null}

            <View style={styles.craftCard}>
              <Text style={styles.craftTitle}>Tag people</Text>
              <Text style={styles.hint}>
                Tag who you watched it with. They’ll get it in their watched list and a nudge to review it too.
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
                        size={20}
                      />
                      <Text style={styles.taggedName} numberOfLines={1}>
                        {person.displayName}
                      </Text>
                      <Ionicons name="close" size={12} color={colors.textFaint} />
                    </PressScale>
                  ))}
                </View>
              ) : null}

              <View style={[styles.tagSearchRow, focusedField === 'people' && styles.fieldFocused]}>
                <Ionicons name="search" size={15} color={colors.textFaint} />
                <TextInput
                  accessibilityLabel="Search people to tag"
                  value={tagQuery}
                  onChangeText={changeTagQuery}
                  onFocus={() => setFocusedField('people')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="Search by name or @username"
                  placeholderTextColor={colors.textFaint}
                  selectionColor={colors.gold}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.tagInput}
                />
                {tagSearching ? <ActivityIndicator size="small" color={colors.gold} /> : null}
              </View>

              {visibleResults.length ? (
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
                        size={30}
                      />
                      <View style={styles.tagResultText}>
                        <Text style={styles.tagResultName} numberOfLines={1}>
                          {person.displayName}
                        </Text>
                        <Text style={styles.tagResultHandle} numberOfLines={1}>
                          @{person.username}
                        </Text>
                      </View>
                      <Ionicons name="add-circle-outline" size={18} color={colors.gold} />
                    </PressScale>
                  ))}
                </View>
              ) : tagQuery.trim().length >= 2 && !tagSearching ? (
                <Text style={styles.hint}>No people found for that name.</Text>
              ) : tagged.length >= 10 ? (
                <Text style={styles.hint}>You can tag up to 10 people.</Text>
              ) : null}
            </View>

            <View style={styles.note}>
              <Ionicons name="people-outline" size={15} color={colors.textFaint} />
              <Text style={styles.noteText}>
                Reviews appear on your profile. Be honest, be kind.
              </Text>
            </View>
          </KeyboardAwareScrollView>
        </View>
      </SafeAreaView>
    </View>
  );
}

function GenreRatingRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (value: number) => void;
}) {
  return (
    <View style={styles.craftRow}>
      <Text style={styles.craftLabel} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.craftSegments}>
        {Array.from({ length: 10 }, (_, index) => {
          const score = index + 1;
          const active = (value ?? 0) >= score;
          const selected = value === score;
          return (
            <PressScale
              key={score}
              accessibilityRole="button"
              accessibilityLabel={`${label} ${score} out of 10`}
              accessibilityState={{ selected }}
              haptic="selection"
              onPress={() => onChange(score)}
              containerStyle={styles.craftSegmentWrap}
              style={[
                styles.craftSegment,
                active && styles.craftSegmentActive,
                selected && styles.craftSegmentSelected,
              ]}>
              <Text style={[
                styles.craftSegmentText,
                active && styles.craftSegmentTextActive,
                selected && styles.craftSegmentTextSelected,
              ]}>
                {score}
              </Text>
            </PressScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  headerTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 20,
  },
  publishTop: {
    minWidth: 76,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  publishTopDisabled: {
    backgroundColor: colors.panelRaised,
  },
  publishTopText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 11.5,
  },
  publishTopTextDisabled: {
    color: colors.textFaint,
  },
  publishErrorWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.dangerTint,
  },
  publishError: {
    flex: 1,
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  content: {
    padding: 20,
    gap: 18,
    paddingBottom: spacing.xxl,
  },
  movieCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 9,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  poster: {
    width: 52,
    height: 78,
    borderRadius: 8,
    backgroundColor: colors.panelRaised,
  },
  posterFallback: { alignItems: 'center', justifyContent: 'center' },
  movieText: { flex: 1, gap: 4 },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  movieTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 29,
  },
  movieMeta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  craftCard: {
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  },
  craftHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  craftTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 21,
    lineHeight: 24,
  },
  craftHint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  hint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 16,
    marginTop: -2,
  },
  hintError: {
    color: colors.danger,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 46,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  fieldFocused: {
    borderColor: colors.goldBorderStrong,
  },
  dateRowInvalid: {
    borderColor: colors.danger,
  },
  dateInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 13,
    paddingVertical: 0,
  },
  verdictRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  verdictChip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  verdictChipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  verdictLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  verdictLabelActive: {
    color: colors.ink,
    fontFamily: fonts.bold,
  },
  craftRow: {
    gap: 5,
  },
  craftLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  craftSegments: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  craftSegmentWrap: { flexBasis: '18%', flexGrow: 1, minWidth: 44 },
  craftSegment: {
    minHeight: 44,
    borderRadius: 6,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  craftSegmentActive: {
    backgroundColor: colors.goldTint,
    borderColor: colors.goldBorder,
  },
  craftSegmentSelected: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  craftSegmentText: {
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 10,
  },
  craftSegmentTextActive: {
    color: colors.gold,
  },
  craftSegmentTextSelected: {
    color: colors.ink,
  },
  taggedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  taggedChip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 3,
    paddingRight: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  taggedName: {
    maxWidth: 120,
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10.5,
  },
  tagSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  tagInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 12.5,
    paddingVertical: 0,
  },
  tagResults: {
    gap: 4,
  },
  tagResult: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: radius.md,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  tagResultText: { flex: 1, gap: 1 },
  tagResultName: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  tagResultHandle: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10,
  },
  moodRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  inputWrap: {
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 14,
    gap: 8,
    minHeight: 210,
  },
  input: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 22,
    minHeight: 160,
    textAlignVertical: 'top',
  },
  inputFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  helper: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  counter: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  noteText: {
    flex: 1,
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 16,
  },
});
