import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/ui/chip';
import { DiscoveryInput, DiscoveryScreen, discoveryStyles as s } from '@/components/ui/discovery-screen';
import { PressScale, triggerHaptic } from '@/components/ui/press-scale';
import { colors, fonts, posterUrl, radius } from '@/constants/tokens';
import { AI_MEDIA_REQUEST_TIMEOUT_MS } from '@/constants/uploads';
import { useApi, useDebouncedValue } from '@/hooks/use-api';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { releaseYear } from '@/lib/format';
import { imageToDataUrl } from '@/lib/image-data';
import { useLibrary } from '@/lib/library-context';
import { readTicketImage, ticketOcrAvailable } from '@/lib/ticket-ocr';
import { parseTicket, ticketFields, ticketSearchTitle, type ScannedTicket } from '@/lib/ticket';
import type { MovieSummary, SearchResults } from '@/types/movie';

export default function ScanTicketScreen() {
  const { user } = useAuth();
  const { refresh } = useLibrary();
  const [image, setImage] = useState('');
  const [title, setTitle] = useState('');
  const [ticket, setTicket] = useState(() => parseTicket(''));
  const [movie, setMovie] = useState<MovieSummary>();
  const [operation, setOperation] = useState<'scan' | 'save' | null>(null);
  const busy = operation !== null;
  const [error, setError] = useState('');
  const searchTitle = ticketSearchTitle(title);
  const term = useDebouncedValue(searchTitle);
  const matches = useApi<SearchResults>(!busy && !movie && term && term === searchTitle ?
    `/api/movies/search?query=${encodeURIComponent(term)}` : null);
  const fuzzy = matches.data?.fuzzy === true;

  async function scan(camera: boolean) {
    if (busy) return;
    setOperation('scan');
    setError('');
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        throw new Error('Allow camera access or choose a saved photo.');
      }
      const result = await (camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync)({
        mediaTypes: ['images'],
        quality: 1,
      });
      if (result.canceled) return;
      const uri = result.assets[0].uri;
      setImage(uri);
      setMovie(undefined);
      setTitle('');
      setTicket(parseTicket(''));

      const local = ticketOcrAvailable
        ? parseTicket(await readTicketImage(uri).catch(() => ''))
        : parseTicket('');
      const applyTicket = (result: ScannedTicket) => {
        setTicket(result);
        setTitle(result.title);
      };
      if (local.title && ticketFields.every(([key]) => local[key])) {
        applyTicket(local);
        return;
      }
      let cloudError = '';
      const imageData = await imageToDataUrl(uri);
      if (imageData) {
        try {
          const { ticket: cloud } = await api<{ ticket: ScannedTicket }>('/api/ai/ticket', {
            method: 'POST',
            body: { image: imageData },
            timeoutMs: AI_MEDIA_REQUEST_TIMEOUT_MS,
          });
          const merged = { ...local, title: cloud.title || local.title };
          for (const [key] of ticketFields) merged[key] = cloud[key] || local[key];
          applyTicket(merged);
          if (!merged.title) setError('Check the details we read and enter the film title below.');
          return;
        } catch (cause) {
          if (cause instanceof Error) cloudError = cause.message;
        }
      }

      applyTicket(local);
      if (!Object.values(local).some(Boolean)) {
        setError(cloudError || 'Could not read this ticket. Fill in the details manually below.');
      } else if (!local.title) {
        setError('We read part of the ticket. Enter the film title and fill in any missing details.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read this image.');
      triggerHaptic('error');
    } finally {
      setOperation(null);
    }
  }

  // Guests must sign in BEFORE entering anything: previously a guest could
  // scan, match and fill every field, then Confirm pushed /sign-in and the
  // post-auth dismissTo('/profile') discarded the image and all entered data.
  if (!user) {
    return (
      <DiscoveryScreen title="Scan a movie ticket">
        <Text style={s.body}>
          Sign in to log a ticket — your screening history is saved to your profile.
        </Text>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Sign in to scan a ticket"
          haptic="selection"
          style={s.action}
          onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signin', returnTo: '/scan-ticket' } })}>
          <Text style={s.actionText}>Sign in to continue</Text>
        </PressScale>
      </DiscoveryScreen>
    );
  }

  async function save() {
    if (!user) return router.push('/sign-in');
    if (!movie || busy) return;
    setOperation('save');
    setError('');
    try {
      const fields = Object.fromEntries(ticketFields.map(([key]) => [key, ticket[key]]));
      await api('/api/library', { method: 'POST', body: {
        movieId: movie.id, title: movie.title, posterPath: movie.posterPath,
        releaseDate: movie.releaseDate, status: 'watched', ticket: fields,
      } });
      await refresh();
      triggerHaptic('success');
      router.replace(`/movie/${movie.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not log this screening.');
      triggerHaptic('error');
    } finally {
      setOperation(null);
    }
  }

  return (
    <DiscoveryScreen title="Scan a movie ticket">
      <Text style={s.body}>
        Add a ticket photo or screenshot, then check the details before saving. Ticket images may
        be sent to our AI provider to read the text.
      </Text>
      <View style={s.row}>
        <Chip icon="image-outline" label="Choose screenshot" disabled={busy} onPress={() => void scan(false)} />
        <Chip icon="camera-outline" label="Take photo" disabled={busy} onPress={() => void scan(true)} />
      </View>
      {!!image && (
        <View style={styles.previewWrap}>
          <Image source={image} style={styles.preview} contentFit="contain" transition={200} />
        </View>
      )}
      {operation === 'scan' && (
        <View style={styles.statusRow}>
          <ActivityIndicator color={colors.gold} />
          <Text accessibilityLiveRegion="polite" style={s.body}>Reading ticket…</Text>
        </View>
      )}
      {!!error && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.error}>
          {error}
        </Text>
      )}
      <Text accessibilityRole="header" style={s.heading}>Match the film</Text>
      <DiscoveryInput label="Movie title" value={title} editable={!busy} autoCorrect={false}
        onChangeText={(value) => { setTitle(value); setMovie(undefined); }} />
      {movie ? (
        <View style={styles.matchedRow}>
          <Text style={[s.body, { flex: 1 }]}>
            Selected: {movie.title} ({releaseYear(movie.releaseDate)})
          </Text>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Change matched film"
            haptic="selection"
            hitSlop={8}
            disabled={busy}
            onPress={() => setMovie(undefined)}>
            <Text style={styles.changeText}>Change</Text>
          </PressScale>
        </View>
      ) : (
        <>
          {fuzzy && !!matches.data?.results.length ? (
            <Text style={s.body}>Closest matches for “{ticketSearchTitle(title)}”</Text>
          ) : null}
          {matches.data?.results.slice(0, 8).map((item) => (
            <PressScale
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${releaseYear(item.releaseDate)}`}
              style={s.item}
              onPress={() => setMovie(item)}>
              <Image
                source={posterUrl(item.posterPath, 'w185') ?? ''}
                style={styles.poster}
                contentFit="cover"
                transition={200}
                recyclingKey={`ticket-match:${item.id}`}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.itemText}>{item.title}</Text>
                <Text style={s.body}>
                  {releaseYear(item.releaseDate)}
                  {item.voteAverage ? ` · ★ ${item.voteAverage.toFixed(1)}` : ''}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
            </PressScale>
          ))}
        </>
      )}
      {!movie && matches.isLoading && (
        <View style={styles.statusRow}>
          <ActivityIndicator color={colors.gold} />
          <Text accessibilityLiveRegion="polite" style={s.body}>Searching films…</Text>
        </View>
      )}
      {!movie && matches.error ? (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Retry film search"
          haptic="selection"
          hitSlop={6}
          onPress={matches.refresh}
          style={styles.inlineRetry}>
          <Ionicons name="alert-circle-outline" size={14} color={colors.danger} />
          <Text accessibilityLiveRegion="polite" style={styles.inlineRetryText}>
            Couldn’t find film matches. Tap to retry.
          </Text>
        </PressScale>
      ) : null}
      {!movie && matches.data?.results.length === 0 && (
        <Text style={s.body}>No matching titles. Edit the title above and we’ll search again.</Text>
      )}
      <Text accessibilityRole="header" style={s.heading}>Screening details</Text>
      {ticketFields.map(([key, label]) => (
        <View key={key} style={styles.field}>
          <Text style={s.body}>{label}</Text>
          <DiscoveryInput label={label} value={ticket[key]} editable={!busy}
            onChangeText={(value) => setTicket((previous) => ({ ...previous, [key]: value }))} />
        </View>
      ))}
      <PressScale
        accessibilityRole="button"
        accessibilityLabel="Confirm and mark watched"
        accessibilityState={{ busy: operation === 'save', disabled: !movie || busy }}
        haptic="light"
        disabled={!movie || busy}
        style={[s.action, (!movie || busy) && styles.disabledAction]}
        onPress={() => void save()}>
        {operation === 'save' ? (
          <ActivityIndicator size="small" color={colors.ink} />
        ) : (
          <Ionicons name="checkmark-circle-outline" size={15} color={colors.ink} />
        )}
        <Text style={s.actionText}>
          {operation === 'save' ? 'Saving…' : 'Confirm and mark watched'}
        </Text>
      </PressScale>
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
  preview: { height: 160 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  poster: { width: 36, height: 54, borderRadius: 5, backgroundColor: colors.panelRaised },
  matchedRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  changeText: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 13 },
  inlineRetry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
  },
  inlineRetryText: {
    flexShrink: 1,
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  field: { gap: 4 },
  disabledAction: { opacity: 0.5 },
});
