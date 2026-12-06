import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { Chip } from '@/components/ui/chip';
import { DiscoveryInput, DiscoveryScreen, discoveryStyles as s } from '@/components/ui/discovery-screen';
import { colors, posterUrl } from '@/constants/tokens';
import { useApi, useDebouncedValue } from '@/hooks/use-api';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { releaseYear } from '@/lib/format';
import { imageToDataUrl } from '@/lib/image-data';
import { useLibrary } from '@/lib/library-context';
import { readTicketImage, ticketOcrAvailable } from '@/lib/ticket-ocr';
import { parseTicket, ticketFields, ticketSearchTitle, type Ticket } from '@/lib/ticket';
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
  const term = useDebouncedValue(ticketSearchTitle(title));
  const matches = useApi<SearchResults>(!movie && term.length > 1 ?
    `/api/movies/search?query=${encodeURIComponent(term)}` : null);
  const fuzzy = matches.data?.fuzzy === true;

  async function scan(camera: boolean) {
    setOperation('scan');
    setError('');
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        throw new Error('Allow camera access or choose a saved photo.');
      }
      const result = await (camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync)({
        mediaTypes: ['images'],
        quality: 0.7,
      });
      if (result.canceled) return;
      const uri = result.assets[0].uri;
      setImage(uri);
      setMovie(undefined);
      setTitle('');
      setTicket(parseTicket(''));

      // JPEG is the most reliable upload format for AI reading.
      let cloudError = '';
      if (user) {
        const imageData = await imageToDataUrl(uri, 'jpeg');
        if (imageData) {
          try {
            const result = await api<{ ticket: Ticket & { title: string } }>('/api/ai/ticket', {
              method: 'POST',
              body: { image: imageData },
            });
            setTicket(result.ticket);
            setTitle(result.ticket.title);
            return;
          } catch (cause) {
            if (cause instanceof Error) cloudError = cause.message;
          }
        }
      }

      if (!ticketOcrAvailable) {
        setError(cloudError || 'Could not read this ticket. Fill in the details manually below.');
        return;
      }
      const text = await readTicketImage(uri);
      const parsed = parseTicket(text);
      setTicket(parsed);
      setTitle(parsed.title);
      if (!text.trim()) setError('No text found. Retake the photo or fill in the details below.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read this image.');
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign in to scan a ticket"
          style={s.action}
          onPress={() => router.push('/sign-in?mode=signin')}>
          <Text style={s.actionText}>Sign in to continue</Text>
        </Pressable>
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
      router.replace(`/movie/${movie.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not log this screening.');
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
        <Chip label="Choose screenshot" disabled={busy} onPress={() => void scan(false)} />
        <Chip label="Take photo" disabled={busy} onPress={() => void scan(true)} />
      </View>
      {!!image && <Image source={image} style={{ height: 140 }} contentFit="contain" />}
      {operation === 'scan' && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIndicator color={colors.gold} />
          <Text style={s.body}>Reading ticket…</Text>
        </View>
      )}
      {!!error && <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
      <Text style={s.heading}>Match the film</Text>
      <DiscoveryInput label="Movie title" value={title} onChangeText={(value) => { setTitle(value); setMovie(undefined); }} />
      {movie ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={[s.body, { flex: 1 }]}>
            Selected: {movie.title} ({releaseYear(movie.releaseDate)})
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change matched film"
            hitSlop={8}
            onPress={() => setMovie(undefined)}>
            <Text style={{ color: colors.gold, fontSize: 13 }}>Change</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {fuzzy && !!matches.data?.results.length ? (
            <Text style={s.body}>Closest matches for “{ticketSearchTitle(title)}”</Text>
          ) : null}
          {matches.data?.results.slice(0, 8).map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${releaseYear(item.releaseDate)}`}
              style={s.item}
              onPress={() => setMovie(item)}>
              <Image source={posterUrl(item.posterPath, 'w185')} style={{ width: 36, height: 54 }} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.itemText}>{item.title}</Text>
                <Text style={s.body}>
                  {releaseYear(item.releaseDate)}
                  {item.voteAverage ? ` · ★ ${item.voteAverage.toFixed(1)}` : ''}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
            </Pressable>
          ))}
        </>
      )}
      {!movie && matches.isLoading && <ActivityIndicator color={colors.gold} />}
      {!movie && matches.error && <Text style={s.error} onPress={matches.refresh}>Couldn’t find film matches. Tap to retry.</Text>}
      {!movie && matches.data?.results.length === 0 && (
        <Text style={s.body}>No matching titles. Edit the title above and we’ll search again.</Text>
      )}
      <Text style={s.heading}>Screening details</Text>
      {ticketFields.map(([key, label]) => (
        <View key={key} style={{ gap: 5 }}>
          <Text style={s.body}>{label}</Text>
          <DiscoveryInput label={label} value={ticket[key]}
            onChangeText={(value) => setTicket((previous) => ({ ...previous, [key]: value }))} />
        </View>
      ))}
      <Pressable accessibilityRole="button" disabled={!movie || busy}
        style={[s.action, (!movie || busy) && { opacity: 0.5 }]} onPress={() => void save()}>
        <Text style={s.actionText}>{operation === 'save' ? 'Saving…' : 'Confirm and mark watched'}</Text>
      </Pressable>
    </DiscoveryScreen>
  );
}
