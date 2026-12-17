import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/ui/chip';
import { DiscoveryScreen, discoveryStyles as s } from '@/components/ui/discovery-screen';
import { PressScale, triggerHaptic } from '@/components/ui/press-scale';
import { colors, fonts, posterUrl, radius } from '@/constants/tokens';
import { AI_MEDIA_LIMIT_LABEL, AI_MEDIA_REQUEST_TIMEOUT_MS } from '@/constants/uploads';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { releaseYear } from '@/lib/format';
import { imageToDataUrl } from '@/lib/image-data';
import { useLibrary } from '@/lib/library-context';
import { canCompressReelVideo, readReelVideo } from '@/lib/reel-video';
import type { MovieSummary, ReelImportResult } from '@/types/movie';

type Added = 'watchlist' | 'watched';

function signInToImport() {
  router.push({ pathname: '/sign-in', params: { mode: 'signin', returnTo: '/import-reel' } });
}

export default function ImportReelScreen() {
  const { user } = useAuth();
  const { getEntry, addToLibrary } = useLibrary();
  const [operation, setOperation] = useState<'pick' | 'prepare' | 'analyze' | 'save' | null>(null);
  const busy = operation !== null;
  const [error, setError] = useState('');
  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [unresolved, setUnresolved] = useState<NonNullable<ReelImportResult['unresolved']>>([]);
  const [summary, setSummary] = useState('');
  const [preview, setPreview] = useState('');

  function startUpload(imagePreview: string) {
    setPreview(imagePreview);
    setMovies([]);
    setUnresolved([]);
    setSummary('');
  }

  async function analyze(payload: { image: string } | { video: string }) {
    setOperation('analyze');
    try {
      const result = await api<ReelImportResult>('/api/ai/reel', {
        method: 'POST',
        body: payload,
        timeoutMs: AI_MEDIA_REQUEST_TIMEOUT_MS,
      });
      setMovies(result.movies);
      setUnresolved(result.unresolved ?? []);
      setSummary(result.summary ?? '');
      if (!result.movies.length && !result.unresolved?.length) {
        setError('No films matched the movie catalog.');
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read this post.');
    }
  }

  async function chooseScreenshot() {
    if (busy) return;
    if (!user) return signInToImport();
    setOperation('pick');
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.75 });
      if (result.canceled) return;
      const uri = result.assets[0].uri;
      startUpload(uri);
      setOperation('prepare');
      const image = await imageToDataUrl(uri);
      if (!image) throw new Error(`Could not prepare that screenshot. Try a JPEG or PNG under ${AI_MEDIA_LIMIT_LABEL}.`);
      await analyze({ image });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read that screenshot.');
    } finally {
      setOperation(null);
    }
  }

  async function chooseRecording() {
    if (busy) return;
    if (!user) return signInToImport();
    setOperation('pick');
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'] });
      if (result.canceled) return;
      startUpload('');
      const video = await readReelVideo(result.assets[0], () => setOperation('prepare'));
      await analyze({ video });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read that recording.');
    } finally {
      setOperation(null);
    }
  }

  const [addingId, setAddingId] = useState<number | null>(null);

  async function add(movie: MovieSummary, status: Added) {
    if (!user) {
      signInToImport();
      return;
    }
    if (busy || addingId !== null) return;
    setAddingId(movie.id);
    const result = await addToLibrary(movie, status);
    setAddingId(null);
    if (result.ok) {
      void Haptics.selectionAsync();
    } else if (result.needsAuth) {
      signInToImport();
    } else {
      setError(result.error ?? 'Could not save that film.');
      triggerHaptic('error');
    }
  }

  async function addAll() {
    if (!movies.length || busy || addingId !== null) return;
    if (!user) return signInToImport();
    setOperation('save');
    setError('');
    try {
      let failed = false;
      for (const movie of movies) {
        if (getEntry(movie.id)) continue;
        const result = await addToLibrary(movie, 'watchlist');
        if (!result.ok) {
          failed = true;
          setError('Some films could not be saved. Try again to add the rest.');
        }
      }
      triggerHaptic(failed ? 'error' : 'success');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save those films.');
      triggerHaptic('error');
    } finally {
      setOperation(null);
    }
  }

  const allAdded = movies.length > 0 && movies.every((movie) => getEntry(movie.id));
  const addAllDisabled = busy || addingId !== null || allAdded;

  return (
    <DiscoveryScreen title="Import from a reel">
      <Text style={s.body}>
        Upload a screenshot or a short recording. We look for films in posters, on-screen text
        and spoken mentions, then check the titles against TMDB.
      </Text>

      <View style={s.row}>
        <Chip icon="image-outline" label="Upload screenshot" disabled={busy || addingId !== null} onPress={() => void chooseScreenshot()} />
        <Chip icon="videocam-outline" label="Upload recording" disabled={busy || addingId !== null} onPress={() => void chooseRecording()} />
      </View>
      {!canCompressReelVideo && (
        <Text style={s.body}>
          This preview can import clips under 3 MB. Open the installed Cineyra app to compress longer
          videos on your device.
        </Text>
      )}

      {!!preview && (
        <View style={styles.previewWrap}>
          <Image source={preview} style={styles.preview} contentFit="contain" transition={200} />
        </View>
      )}
      {operation && operation !== 'pick' && (
        <View style={styles.statusRow}>
          <ActivityIndicator color={colors.gold} />
          <Text style={s.body} accessibilityLiveRegion="polite">
            {operation === 'prepare' ? 'Preparing your upload…' :
              operation === 'save' ? 'Adding films to your watchlist…' : 'Looking for films…'}
          </Text>
        </View>
      )}
      {!!error && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.error}>
          {error}
        </Text>
      )}
      {!!summary && <Text style={s.body}>{summary}</Text>}

      {movies.length ? (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={s.heading}>{movies.length} films found</Text>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={allAdded ? 'All films are in your library' : 'Add all to watchlist'}
            accessibilityState={{ busy: operation === 'save', disabled: addAllDisabled }}
            haptic="light"
            disabled={addAllDisabled}
            onPress={() => void addAll()}
            style={[s.action, addAllDisabled && styles.disabledAction]}>
            {operation === 'save' ? (
              <ActivityIndicator size="small" color={colors.ink} />
            ) : (
              <Ionicons name="add-circle-outline" size={15} color={colors.ink} />
            )}
            <Text style={s.actionText}>
              {allAdded ? 'All in your library' : operation === 'save' ? 'Adding…' : 'Add all to watchlist'}
            </Text>
          </PressScale>
          {movies.map((movie) => {
            const state = getEntry(movie.id)?.status;
            return (
              <View key={movie.id} style={styles.movieRow}>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${movie.title}`}
                  haptic="selection"
                  onPress={() => router.push(`/movie/${movie.id}`)}>
                  <Image
                    source={posterUrl(movie.posterPath, 'w185')}
                    style={styles.poster}
                    contentFit="cover"
                    transition={200}
                    recyclingKey={`import:${movie.id}`}
                  />
                </PressScale>
                <View style={styles.movieText}>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${movie.title}`}
                    haptic="selection"
                    hitSlop={4}
                    onPress={() => router.push(`/movie/${movie.id}`)}
                    style={styles.movieTitlePress}>
                    <Text style={styles.movieTitle} numberOfLines={2}>
                      {movie.title}
                    </Text>
                  </PressScale>
                  <Text style={styles.movieMeta}>
                    {releaseYear(movie.releaseDate)}
                    {movie.voteAverage ? ` · ★ ${movie.voteAverage.toFixed(1)}` : ''}
                  </Text>
                  {state ? (
                    <Text style={styles.movieState}>
                      {state === 'watchlist' ? 'In your watchlist' : 'Marked watched'}
                    </Text>
                  ) : null}
                </View>
                {addingId === movie.id ? (
                  <ActivityIndicator size="small" color={colors.gold} />
                ) : state !== 'watched' ? (
                  <View style={styles.rowActions}>
                    {!state && (
                      <PressScale
                        accessibilityRole="button"
                        accessibilityLabel={`Add ${movie.title} to watchlist`}
                        accessibilityState={{ disabled: busy || addingId !== null }}
                        haptic="selection"
                        hitSlop={4}
                        disabled={busy || addingId !== null}
                        onPress={() => void add(movie, 'watchlist')}
                        style={styles.iconAction}>
                        <Ionicons name="bookmark-outline" size={16} color={colors.gold} />
                      </PressScale>
                    )}
                    <PressScale
                      accessibilityRole="button"
                      accessibilityLabel={`Mark ${movie.title} watched`}
                      accessibilityState={{ disabled: busy || addingId !== null }}
                      haptic="selection"
                      hitSlop={4}
                      disabled={busy || addingId !== null}
                      onPress={() => void add(movie, 'watched')}
                      style={styles.iconActionMuted}>
                      <Ionicons name="checkmark" size={16} color={colors.textSecondary} />
                    </PressScale>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {unresolved.length > 0 && (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={s.heading}>Check the remaining titles</Text>
          {unresolved.map((item) => (
            <View key={`${item.title}:${item.year ?? ''}`} style={{ gap: 5 }}>
              <Text style={s.itemText}>{item.title}{item.year ? ` (${item.year})` : ''}</Text>
              {item.candidates.length ? item.candidates.map((candidate) => (
                <PressScale
                  key={candidate.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${candidate.title}, ${releaseYear(candidate.releaseDate)}`}
                  disabled={busy || addingId !== null}
                  style={s.item}
                  onPress={() => {
                    setMovies((previous) => previous.some((movie) => movie.id === candidate.id)
                      ? previous : [...previous, candidate]);
                    setUnresolved((previous) => previous.filter((entry) => entry !== item));
                  }}>
                  <Image
                    source={posterUrl(candidate.posterPath, 'w185') ?? ''}
                    style={styles.candidatePoster}
                    contentFit="cover"
                    transition={200}
                    recyclingKey={`import-candidate:${candidate.id}`}
                  />
                  <Text style={s.itemText}>{candidate.title} · {releaseYear(candidate.releaseDate)}</Text>
                </PressScale>
              )) : <Text style={s.body}>No TMDB match found for this title.</Text>}
            </View>
          ))}
        </View>
      )}

      <Text style={s.body}>
        Uploads are sent to the AI provider for analysis and aren’t stored by Cineyra.
      </Text>
    </DiscoveryScreen>
  );
}

const styles = StyleSheet.create({
  previewWrap: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  preview: { height: 190 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  section: { gap: 10 },
  disabledAction: { opacity: 0.5 },
  movieRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  poster: { width: 40, height: 60, borderRadius: 6, backgroundColor: colors.panelRaised },
  movieText: { flex: 1, gap: 1 },
  movieTitlePress: { alignSelf: 'flex-start' },
  movieTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 17,
  },
  movieMeta: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 11 },
  movieState: { color: colors.gold, fontFamily: fonts.medium, fontSize: 10.5 },
  rowActions: { flexDirection: 'row', gap: 6 },
  iconAction: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  iconActionMuted: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  candidatePoster: { width: 36, height: 54, borderRadius: 5, backgroundColor: colors.panelRaised },
});
