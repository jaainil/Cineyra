import { Image } from 'expo-image';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';

import { Chip } from '@/components/ui/chip';
import { DiscoveryScreen, discoveryStyles as s } from '@/components/ui/discovery-screen';
import { colors, posterUrl } from '@/constants/tokens';
import { AI_MEDIA_LIMIT_LABEL, MAX_AI_MEDIA_BYTES } from '@/constants/uploads';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { releaseYear } from '@/lib/format';
import { imageToDataUrl } from '@/lib/image-data';
import { useLibrary } from '@/lib/library-context';
import type { MovieSummary } from '@/types/movie';

type Added = 'watchlist' | 'watched';

export default function ImportReelScreen() {
  const { user } = useAuth();
  const { getEntry, addToLibrary } = useLibrary();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [preview, setPreview] = useState('');

  async function analyze(payload: { image?: string; video?: string }) {
    if (!user) {
      router.push('/sign-in');
      return;
    }
    setError('');
    setMovies([]);
    try {
      const result = await api<{ movies: MovieSummary[] }>('/api/ai/reel', {
        method: 'POST',
        body: payload,
      });
      setMovies(result.movies);
      if (!result.movies.length) {
        setError('The AI found titles but no TMDB matches. Try a clearer screenshot.');
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read this post.');
    }
  }

  async function chooseScreenshot() {
    if (busy) return;
    if (!user) return router.push('/sign-in');
    setBusy(true);
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.75 });
      if (result.canceled) return;
      const uri = result.assets[0].uri;
      setPreview(uri);
      const image = await imageToDataUrl(uri, 'jpeg');
      if (!image) throw new Error(`Could not prepare that screenshot. Try a JPEG or PNG under ${AI_MEDIA_LIMIT_LABEL}.`);
      await analyze({ image });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read that screenshot.');
    } finally {
      setBusy(false);
    }
  }

  async function chooseRecording() {
    if (busy) return;
    if (!user) return router.push('/sign-in');
    setBusy(true);
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'] });
      if (result.canceled) return;
      setPreview('');
      const asset = result.assets[0];
      const file = Platform.OS === 'web' ? null : new File(asset.uri);
      const size = asset.file?.size ?? file?.size ?? asset.fileSize ?? 0;
      const extension = (asset.fileName ?? file?.name ?? '').split('.').pop()?.toLowerCase();
      const mime = asset.mimeType === 'video/quicktime' ? 'video/mov' : asset.mimeType;
      const format = mime && /^video\/(?:mp4|mov|webm)$/.test(mime)
        ? mime : `video/${extension}`;
      if (size <= 0 || size > MAX_AI_MEDIA_BYTES || !/^video\/(?:mp4|mov|webm)$/.test(format)) {
        throw new Error(`Choose an MP4, MOV or WebM up to ${AI_MEDIA_LIMIT_LABEL}, or try a screenshot.`);
      }
      const dataUrl = file
        ? `data:${format};base64,${await file.base64()}`
        : await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).replace(/^data:[^;]*;/, `data:${format};`));
            reader.onerror = reject;
            if (asset.file) reader.readAsDataURL(asset.file);
            else reject(new Error('Could not open that recording.'));
          });
      await analyze({ video: dataUrl });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read that recording.');
    } finally {
      setBusy(false);
    }
  }

  const [addingId, setAddingId] = useState<number | null>(null);

  async function add(movie: MovieSummary, status: Added) {
    if (!user) {
      router.push('/sign-in');
      return;
    }
    if (addingId !== null) return;
    setAddingId(movie.id);
    const result = await addToLibrary(movie, status);
    setAddingId(null);
    if (result.ok) {
      void Haptics.selectionAsync();
    } else if (result.needsAuth) {
      router.push('/sign-in');
    } else {
      setError(result.error ?? 'Could not save that film.');
    }
  }

  async function addAll() {
    if (!movies.length || busy) return;
    if (!user) return router.push('/sign-in');
    setBusy(true);
    setError('');
    for (const movie of movies) {
      if (getEntry(movie.id)) continue;
      const result = await addToLibrary(movie, 'watchlist');
      if (!result.ok) setError('Some films could not be saved. Try again to add the rest.');
    }
    setBusy(false);
  }

  return (
    <DiscoveryScreen title="Import from a reel">
      <Text style={s.body}>
        Choose a screenshot or a recording up to {AI_MEDIA_LIMIT_LABEL}. Our AI provider reads
        the upload so we can match the films to TMDB.
      </Text>

      <View style={s.row}>
        <Chip label="Upload screenshot" disabled={busy} onPress={() => void chooseScreenshot()} />
        <Chip label="Upload recording" disabled={busy} onPress={() => void chooseRecording()} />
      </View>

      {!!preview && <Image source={preview} style={{ height: 160 }} contentFit="contain" />}
      {busy && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIndicator color={colors.gold} />
          <Text style={s.body}>Looking for films…</Text>
        </View>
      )}
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={s.error}>
          {error}
        </Text>
      )}

      {movies.length ? (
        <View style={{ gap: 10 }}>
          <Text style={s.heading}>{movies.length} films found</Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy || movies.every((movie) => getEntry(movie.id))}
            onPress={() => void addAll()}
            style={[s.action, (busy || movies.every((movie) => getEntry(movie.id))) && { opacity: 0.5 }]}>
            <Text style={s.actionText}>
              {movies.every((movie) => getEntry(movie.id)) ? 'All in your library' : 'Add all to watchlist'}
            </Text>
          </Pressable>
          {movies.map((movie) => {
            const state = getEntry(movie.id)?.status;
            return (
              <View
                key={movie.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 11,
                  padding: 9,
                  borderRadius: 14,
                  backgroundColor: colors.panel,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}>
                <Pressable onPress={() => router.push(`/movie/${movie.id}`)}>
                  <Image
                    source={posterUrl(movie.posterPath, 'w185')}
                    style={{ width: 42, height: 63, borderRadius: 6 }}
                  />
                </Pressable>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    onPress={() => router.push(`/movie/${movie.id}`)}
                    style={{ color: colors.text, fontWeight: '600', fontSize: 12.5 }}
                    numberOfLines={2}>
                    {movie.title}
                  </Text>
                  <Text style={{ color: colors.textFaint, fontSize: 10 }}>
                    {releaseYear(movie.releaseDate)}
                    {movie.voteAverage ? ` · ★ ${movie.voteAverage.toFixed(1)}` : ''}
                  </Text>
                  {state ? (
                    <Text style={{ color: colors.gold, fontSize: 9.5 }}>
                      {state === 'watchlist' ? 'In your watchlist' : 'Marked watched'}
                    </Text>
                  ) : null}
                </View>
                {state !== 'watched' ? (
                  <View style={{ gap: 5 }}>
                    {!state && <Pressable disabled={busy || addingId !== null} onPress={() => void add(movie, 'watchlist')}>
                      <Text style={{ color: colors.gold, fontSize: 10, fontWeight: '600' }}>
                        Watchlist
                      </Text>
                    </Pressable>}
                    <Pressable disabled={busy || addingId !== null} onPress={() => void add(movie, 'watched')}>
                      <Text style={{ color: colors.textSecondary, fontSize: 10 }}>
                        Watched
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      <Text style={s.body}>
        Upload only lists you have permission to share. Screenshots are sent to the AI provider
        for transcription and are not stored by Cineyra.
      </Text>
    </DiscoveryScreen>
  );
}
