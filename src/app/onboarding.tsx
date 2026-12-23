import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  css,
  useReducedMotion,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Chip } from '@/components/ui/chip';
import { PressScale } from '@/components/ui/press-scale';
import {
  DEFAULT_COUNTRY_CODE,
  QUICK_COUNTRIES,
  countryCodeFromLocale,
  countryLabel,
  normalizeCountryCode,
  searchCountries,
  type Country,
} from '@/constants/countries';
import { DIRECTOR_SUGGESTIONS } from '@/constants/directors';
import { GENRES } from '@/constants/genres';
import { INDUSTRIES } from '@/constants/industries';
import { DURATION, EASE_OUT } from '@/constants/motion';
import { LANGUAGES } from '@/constants/taste';
import { colors, fonts, posterUrl, radius, spacing } from '@/constants/tokens';
import { useApi, useDebouncedValue } from '@/hooks/use-api';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { offlineHome, offlineSearch } from '@/lib/offline';
import { VIBES } from '@/lib/vibes';
import type {
  MovieSummary,
  PersonSearchResult,
  SearchResults,
  TasteDirector,
  TasteProfile,
} from '@/types/movie';

type StepKey =
  | 'location'
  | 'industries'
  | 'languages'
  | 'genres'
  | 'moods'
  | 'directors'
  | 'films';
type WizardStep = { key: StepKey; label: string };

const STEPS: WizardStep[] = [
  { key: 'location', label: 'Location' },
  { key: 'industries', label: 'Industries' },
  { key: 'languages', label: 'Languages' },
  { key: 'genres', label: 'Genres' },
  { key: 'moods', label: 'Moods' },
  { key: 'directors', label: 'Directors' },
];
const FIRST_RUN_STEPS: WizardStep[] = [...STEPS, { key: 'films', label: 'Films' }];

type LocationState = 'idle' | 'requesting' | 'locating' | 'ready' | 'denied' | 'error' | 'manual';

const LOCATION_MESSAGES: Record<LocationState, string> = {
  idle: 'Optional. Used for streaming services and release dates.',
  requesting: 'Asking for location permission…',
  locating: 'Finding your country from your location…',
  ready: 'Matched from your location. Tap another country to change it.',
  denied: 'Location access is off. Pick your country below.',
  error: "Couldn't detect your location. Pick your country below.",
  manual: 'Used for streaming availability and cinema releases.',
};

const TITLES: Record<StepKey, string> = {
  location: 'Where are you watching from?',
  industries: 'Which film worlds?',
  languages: 'Which languages do you seek out?',
  genres: 'What do you love?',
  moods: 'How do you want films to feel?',
  directors: 'Who do you follow?',
  films: 'Which films did you love?',
};

const SUBTITLES: Record<StepKey, string> = {
  location:
    'Your country shapes streaming services and cinema release dates. We ask once, and you can always change it.',
  industries: 'Pick the industries you return to. We will mix them into your home feed.',
  languages: 'Original audio preferences, separate from industry and region.',
  genres: 'Choose any genres you enjoy.',
  moods: 'Moods you pick here are used for Mood Match and your taste profile.',
  directors: 'Add directors you trust, if you like.',
  films: 'Pick films you have seen and loved. Recommendations start from these.',
};

function chunk<T>(items: T[], size: number) {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

const progressMotion = css.create({
  bar: {
    transitionProperty: 'backgroundColor',
    transitionDuration: 200,
    transitionTimingFunction: 'ease-out',
  },
});

export default function OnboardingScreen() {
  const { user, isLoading: authLoading } = useAuth();
  const params = useLocalSearchParams<{ edit?: string }>();
  const isEdit = params.edit === '1';
  const steps = isEdit ? STEPS : FIRST_RUN_STEPS;

  const [step, setStep] = useState(0);
  const [country, setCountry] = useState(() =>
    isEdit
      ? DEFAULT_COUNTRY_CODE
      : countryCodeFromLocale() ?? DEFAULT_COUNTRY_CODE
  );
  const [countryQuery, setCountryQuery] = useState('');
  const [locationState, setLocationState] = useState<LocationState>('idle');
  const [industries, setIndustries] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [genres, setGenres] = useState<number[]>([]);
  const [moods, setMoods] = useState<string[]>([]);
  const [directors, setDirectors] = useState<TasteDirector[]>([]);
  const [starterFilms, setStarterFilms] = useState<MovieSummary[]>([]);
  const [filmQuery, setFilmQuery] = useState('');
  const [query, setQuery] = useState('');
  const [aiText, setAiText] = useState('');
  const [aiSummary, setAiSummary] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(!isEdit);
  const locationBusy = useRef(false);
  const locationRequested = useRef(false);
  const manualCountryChoice = useRef(false);
  const [stepDirection, setStepDirection] = useState(1);
  const reducedMotion = useReducedMotion();
  const stepKey = steps[step]?.key ?? 'location';
  const stepEntering = reducedMotion
    ? FadeIn.duration(DURATION.state)
    : (stepDirection < 0 ? FadeInUp : FadeInDown).duration(DURATION.move).easing(EASE_OUT);

  /* eslint-disable react-hooks/set-state-in-effect -- step-scoped errors must not follow the user */
  useEffect(() => {
    setError(null);
  }, [stepKey]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const directorTerm = query.trim();
  const debouncedDirectorTerm = useDebouncedValue(directorTerm, 350);
  const searchingDirectors = directorTerm.length >= 2;
  const directorDebouncing = searchingDirectors && directorTerm !== debouncedDirectorTerm;
  const peopleQuery = useApi<{ people: PersonSearchResult[] }>(
    stepKey === 'directors' && searchingDirectors && !directorDebouncing
      ? `/api/people/search?query=${encodeURIComponent(debouncedDirectorTerm)}`
      : null
  );
  const filmTerm = filmQuery.trim();
  const debouncedFilmTerm = useDebouncedValue(filmTerm, 350);
  const searchingFilms = filmTerm.length >= 2;
  const filmDebouncing = searchingFilms && filmTerm !== debouncedFilmTerm;
  const filmResults = useApi<SearchResults>(
    stepKey === 'films' && searchingFilms && !filmDebouncing
      ? `/api/movies/search?query=${encodeURIComponent(debouncedFilmTerm)}`
      : null
  );
  const filmLoading = filmDebouncing || filmResults.isLoading;
  const starterChoices = filmLoading ? [] : searchingFilms
    ? filmResults.data?.results ?? offlineSearch(filmTerm)
    : offlineHome.popular;
  const preferencesQuery = useApi<{ preferences: TasteProfile | null }>(
    isEdit ? '/api/preferences' : null
  );

  /* eslint-disable react-hooks/set-state-in-effect -- hydrate the edit form once saved taste arrives */
  useEffect(() => {
    if (!isEdit || hydrated || !preferencesQuery.data) return;
    const profile = preferencesQuery.data.preferences;
    if (profile) {
      setCountry(normalizeCountryCode(profile.country) ?? DEFAULT_COUNTRY_CODE);
      setIndustries(profile.industries);
      setLanguages(profile.languages);
      setGenres(profile.genres.map((genre) => genre.id));
      setMoods(profile.moods);
      setDirectors(profile.directors);
    }
    setHydrated(true);
  }, [isEdit, hydrated, preferencesQuery.data]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Ask once on the first run. Edit mode keeps the saved country until asked again.
  useEffect(() => {
    if (isEdit || !hydrated || stepKey !== 'location' || locationRequested.current) return;
    locationRequested.current = true;
    void requestCountryFromLocation();
  }, [hydrated, isEdit, stepKey]);

  const countryResults = useMemo(() => {
    const results = searchCountries(countryQuery);
    // Unfiltered, the full ~250-country list mounted at first paint.
    return countryQuery.trim() ? results : results.slice(0, 30);
  }, [countryQuery]);

  const suggestions = useMemo(() => {
    const keys = industries.length ? industries : Object.keys(DIRECTOR_SUGGESTIONS);
    return [...new Set(keys.flatMap((key) => DIRECTOR_SUGGESTIONS[key] ?? []))].slice(0, 8);
  }, [industries]);

  const selectedGenres = useMemo(
    () => GENRES.filter((genre) => genres.includes(genre.id)),
    [genres]
  );

  function toggleIndustry(key: string) {
    void Haptics.selectionAsync();
    setIndustries((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key]
    );
  }

  function toggleLanguage(code: string) {
    void Haptics.selectionAsync();
    setLanguages((current) =>
      current.includes(code)
        ? current.filter((item) => item !== code)
        : [...current, code]
    );
  }

  function toggleGenre(id: number) {
    void Haptics.selectionAsync();
    setGenres((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    );
  }

  function toggleMood(mood: string) {
    void Haptics.selectionAsync();
    setMoods((current) => current.includes(mood)
      ? current.filter((item) => item !== mood)
      : current.length < 6 ? [...current, mood] : current);
  }

  function toggleDirector(person: PersonSearchResult | TasteDirector) {
    void Haptics.selectionAsync();
    setDirectors((current) =>
      current.some((director) => director.id === person.id)
        ? current.filter((director) => director.id !== person.id)
        : [
            ...current,
            {
              id: person.id,
              name: person.name,
              profilePath: 'profilePath' in person ? person.profilePath : null,
            },
          ]
    );
  }

  function selectCountry(code: string) {
    const normalized = normalizeCountryCode(code);
    if (!normalized) return;
    manualCountryChoice.current = true;
    void Haptics.selectionAsync();
    setCountry(normalized);
    setLocationState('manual');
  }

  async function requestCountryFromLocation() {
    if (locationBusy.current) return;
    locationBusy.current = true;
    manualCountryChoice.current = false;
    setLocationState('requesting');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (manualCountryChoice.current) return;
      if (permission.status !== 'granted') {
        setLocationState('denied');
        return;
      }
      setLocationState('locating');
      const services = await Location.hasServicesEnabledAsync().catch(() => true);
      if (manualCountryChoice.current) return;
      if (!services) {
        setLocationState('denied');
        return;
      }

      const lastKnown = await Location.getLastKnownPositionAsync({
        maxAge: 10 * 60 * 1000,
        requiredAccuracy: 100_000,
      }).catch(() => null);
      if (manualCountryChoice.current) return;
      const position =
        lastKnown ??
        (await Promise.race([
          Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Low,
            mayShowUserSettingsDialog: false,
          }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
        ]));
      if (manualCountryChoice.current) return;
      if (!position) {
        setLocationState('error');
        return;
      }

      const addresses = await Location.reverseGeocodeAsync({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      });
      if (manualCountryChoice.current) return;
      const detected = addresses
        .map((address) => normalizeCountryCode(address.isoCountryCode))
        .find((code): code is string => !!code);
      if (!detected) {
        setLocationState('error');
        return;
      }
      setCountry(detected);
      setLocationState('ready');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      if (!manualCountryChoice.current) setLocationState('error');
    } finally {
      locationBusy.current = false;
    }
  }

  function goBack() {
    if (step > 0) {
      setStepDirection(-1);
      setStep((value) => value - 1);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/profile');
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step <= 0) return false;
      goBack();
      return true;
    });
    return () => subscription.remove();
  });

  async function askAi() {
    if (aiBusy || aiText.trim().length < 8) return;
    setAiBusy(true);
    setAiSummary('');
    setError(null);
    try {
      const result = await api<{
        suggestion: {
          summary: string;
          industries: string[];
          genres: { id: number; name: string }[];
          directors: TasteDirector[];
        };
      }>('/api/ai/taste', {
        method: 'POST',
        body: {
          description: aiText.trim(),
          industries,
          genres: selectedGenres.map((genre) => genre.name),
          directors: directors.map((director) => director.name),
        },
      });

      setIndustries((current) => [
        ...new Set([...current, ...result.suggestion.industries]),
      ]);
      setGenres((current) => [
        ...new Set([...current, ...result.suggestion.genres.map((genre) => genre.id)]),
      ]);
      setDirectors((current) => {
        const next = [...current];
        for (const director of result.suggestion.directors) {
          if (!next.some((item) => item.id === director.id)) next.push(director);
        }
        return next;
      });
      setAiSummary(result.suggestion.summary);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that yet.');
    } finally {
      setAiBusy(false);
    }
  }

  function skip() {
    if (isEdit) router.back();
    else router.replace('/');
  }

  async function finish() {
    if (busy || authLoading) return;
    if (!user) {
      router.dismissTo('/sign-in');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api<{ preferences: TasteProfile }>('/api/preferences', {
        method: 'POST',
        body: {
          country,
          industries,
          languages,
          genres: selectedGenres,
          moods,
          directors,
          onboardingCompleted: true,
          ...(starterFilms.length ? { starterMovieIds: starterFilms.map(({ id }) => id) } : {}),
        },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (isEdit) router.back();
      else router.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your taste profile.');
    } finally {
      setBusy(false);
    }
  }

  if (isEdit && !hydrated) {
    if (preferencesQuery.error && !preferencesQuery.data) {
      return (
        <View style={styles.loadingRoot}>
          <Text style={styles.loadErrorTitle}>Couldn’t load your taste profile</Text>
          <Text style={styles.loadErrorBody}>{preferencesQuery.error}</Text>
          <View style={styles.loadErrorActions}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Retry loading your taste profile"
              haptic="selection"
              hitSlop={4}
              onPress={preferencesQuery.refresh}
              style={styles.loadErrorButton}>
              <Text style={styles.loadErrorButtonText}>Retry</Text>
            </PressScale>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              haptic="selection"
              hitSlop={4}
              onPress={goBack}
              style={styles.loadErrorButton}>
              <Text style={styles.loadErrorButtonText}>Cancel</Text>
            </PressScale>
          </View>
        </View>
      );
    }
    return (
      <View style={styles.loadingRoot}>
        <ActivityIndicator color={colors.gold} />
      </View>
    );
  }

  const title = TITLES[stepKey];
  const subtitle = SUBTITLES[stepKey];
  const isFinalStep = step === steps.length - 1;
  const nextBusy = busy || (isFinalStep && authLoading);
  const hasEmptySelection =
    (stepKey === 'industries' && !industries.length) ||
    (stepKey === 'languages' && !languages.length) ||
    (stepKey === 'genres' && !genres.length) ||
    (stepKey === 'moods' && !moods.length);
  const nextLabel = isFinalStep
    ? (isEdit ? 'Save taste' : 'Build my home')
    : (hasEmptySelection ? 'Skip this step' : 'Continue');

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={styles.safe}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.flex}>
          <View style={styles.topBar}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Go back"
              haptic="selection"
              onPress={goBack}
              style={styles.iconButton}>
              <Ionicons name="arrow-back" size={19} color={colors.text} />
            </PressScale>
            <Text style={styles.brand}>CINEYRA</Text>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={isEdit ? 'Cancel editing taste profile' : 'Skip taste setup'}
              haptic="selection"
              onPress={skip}
              style={styles.skipButton}>
              <Text style={styles.skip}>{isEdit ? 'Cancel' : 'Skip'}</Text>
            </PressScale>
          </View>

          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {error ? (
              <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.errorBox}>
                <Ionicons name="alert-circle" size={15} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
            <View
              accessibilityRole="progressbar"
              accessibilityValue={{
                min: 1,
                max: steps.length,
                now: step + 1,
                text: `Step ${step + 1} of ${steps.length}: ${steps[step]?.label ?? ''}`,
              }}
              style={styles.progress}>
              <View style={styles.progressHeading}>
                <Text style={styles.eyebrow}>{isEdit ? 'Taste profile' : 'Taste setup'}</Text>
                <Text style={styles.progressLabel}>{step + 1} / {steps.length} · {steps[step]?.label}</Text>
              </View>
              <View style={styles.progressRow}>
                {steps.map((item, index) => (
                  <Animated.View
                    key={item.key}
                    style={[
                      styles.progressBar,
                      progressMotion.bar,
                      index < step && styles.progressBarComplete,
                      index === step && styles.progressBarActive,
                    ]}
                  />
                ))}
              </View>
            </View>

            <Animated.View key={stepKey} entering={stepEntering} style={styles.stepBody}>
            <View style={styles.heading}>
              <Text accessibilityRole="header" style={styles.title}>{title}</Text>
              <Text style={styles.subtitle}>{subtitle}</Text>
            </View>

            {stepKey === 'location' ? (
              <View style={styles.locationStep}>
                <View style={styles.locationCard}>
                  <View style={styles.locationCardTop}>
                    <View style={styles.locationIcon}>
                      <Ionicons name="location-outline" size={18} color={colors.gold} />
                    </View>
                    <Text style={styles.locationCountry}>
                      Watching from {countryLabel(country)}
                    </Text>
                  </View>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel="Use my current location"
                    containerStyle={styles.locationButtonWrap}
                    accessibilityState={{
                      busy: locationState === 'requesting' || locationState === 'locating',
                      disabled: locationState === 'requesting' || locationState === 'locating',
                    }}
                    haptic="selection"
                    disabled={locationState === 'requesting' || locationState === 'locating'}
                    onPress={() => void requestCountryFromLocation()}
                    style={styles.locationButton}>
                    {locationState === 'requesting' || locationState === 'locating' ? (
                      <ActivityIndicator size="small" color={colors.gold} />
                    ) : (
                      <>
                        <Ionicons name="navigate-outline" size={14} color={colors.gold} />
                        <Text style={styles.locationButtonText}>Use my location</Text>
                      </>
                    )}
                  </PressScale>
                  <Text accessibilityLiveRegion="polite" style={styles.locationMessage}>
                    {LOCATION_MESSAGES[locationState]}
                  </Text>
                  <Text style={styles.locationPrivacy}>
                    Your location is used once to find your country. We store just the country.
                  </Text>
                </View>

                <View style={styles.suggestionBlock}>
                  <Text style={styles.suggestionLabel}>Quick picks</Text>
                  <View style={styles.suggestionWrap}>
                    {QUICK_COUNTRIES.map((item) => (
                      <Chip
                        key={item.code}
                        label={item.name}
                        active={country === item.code}
                        haptic={false}
                        style={styles.chip}
                        onPress={() => selectCountry(item.code)}
                      />
                    ))}
                  </View>
                </View>

                <View style={styles.searchBar}>
                  <Ionicons name="search" size={17} color={colors.textFaint} />
                  <TextInput
                    accessibilityLabel="Search countries"
                    value={countryQuery}
                    onChangeText={setCountryQuery}
                    placeholder="Search all countries"
                    placeholderTextColor={colors.textFaint}
                    selectionColor={colors.gold}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.searchInput}
                  />
                  {countryQuery.length ? (
                    <PressScale
                      accessibilityRole="button"
                      accessibilityLabel="Clear country search"
                      haptic="selection"
                      onPress={() => setCountryQuery('')}
                      style={styles.clearSearch}>
                      <Ionicons name="close-circle" size={17} color={colors.textFaint} />
                    </PressScale>
                  ) : null}
                </View>

                <View style={styles.countryList}>
                  <ScrollView
                    nestedScrollEnabled
                    removeClippedSubviews
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}>
                    {countryResults.map((item: Country) => {
                      const active = country === item.code;
                      return (
                        <PressScale
                          key={item.code}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          haptic="none"
                          onPress={() => selectCountry(item.code)}
                          style={[styles.countryRow, active && styles.countryRowActive]}>
                          <Text style={[styles.countryName, active && styles.countryNameActive]}>
                            {item.name}
                          </Text>
                          {active ? (
                            <Ionicons name="checkmark-circle" size={18} color={colors.gold} />
                          ) : null}
                        </PressScale>
                      );
                    })}
                    {!countryResults.length ? (
                      <Text style={styles.emptyPeople}>
                        No countries found. Try another spelling.
                      </Text>
                    ) : null}
                  </ScrollView>
                  {!countryQuery.trim() ? (
                    <Text style={styles.emptyPeople}>
                      Showing quick picks — type above to search every country.
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}

            {stepKey === 'industries' ? (
              <View style={styles.aiCard}>
                <View style={styles.aiHeader}>
                  <Ionicons name="sparkles" size={15} color={colors.gold} />
                  <Text style={styles.aiTitle}>Describe your taste in one line</Text>
                </View>
                <Text style={styles.aiHint}>
                  One line is enough — a mood, a language, a director, or three films you love.
                </Text>
                <Text style={styles.aiDisclosure}>
                  Sent to an AI provider only to build this profile. Do not include personal details.
                </Text>
                <View style={styles.aiRow}>
                  <TextInput
                    accessibilityLabel="Describe your taste in one line"
                    value={aiText}
                    onChangeText={setAiText}
                    placeholder="Warm Hindi comedies, Nolan, Korean thrillers…"
                    placeholderTextColor={colors.textFaint}
                    selectionColor={colors.gold}
                    style={styles.aiInput}
                    returnKeyType="send"
                    onSubmitEditing={() => void askAi()}
                  />
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel="Ask AI for taste suggestions"
                    accessibilityState={{ busy: aiBusy, disabled: aiBusy || aiText.trim().length < 8 }}
                    haptic="selection"
                    disabled={aiBusy || aiText.trim().length < 8}
                    onPress={() => void askAi()}
                    style={[
                      styles.aiButton,
                      (aiBusy || aiText.trim().length < 8) && styles.aiButtonDisabled,
                    ]}>
                    {aiBusy ? (
                      <ActivityIndicator size="small" color={colors.ink} />
                    ) : (
                      <Text style={styles.aiButtonText}>Ask</Text>
                    )}
                  </PressScale>
                </View>
                {aiSummary ? <Text style={styles.aiSummary}>{aiSummary}</Text> : null}
              </View>
            ) : null}

            {stepKey === 'industries' ? (
              <View style={styles.industryGrid}>
                {chunk(INDUSTRIES, 2).map((row, rowIndex) => (
                  <View key={`row-${rowIndex}`} style={styles.industryRow}>
                    {row.map((industry) => {
                      const active = industries.includes(industry.key);
                      return (
                        <PressScale
                          key={industry.key}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => toggleIndustry(industry.key)}
                          containerStyle={styles.industryCardWrap}
                          style={[
                            styles.industryCard,
                            active && styles.industryCardActive,
                          ]}>
                          <View style={styles.industryTop}>
                            <Text
                              style={[
                                styles.industryLabel,
                                active && styles.selectedLabel,
                              ]}>
                              {industry.label}
                            </Text>
                            <Ionicons
                              name={active ? 'checkmark-circle' : 'add-circle-outline'}
                              size={17}
                              color={active ? colors.gold : colors.textFaint}
                            />
                          </View>
                          <Text
                            style={[
                              styles.industryDescription,
                              active && styles.selectedDescription,
                            ]}>
                            {industry.description}
                          </Text>
                        </PressScale>
                      );
                    })}
                    {row.length === 1 ? <View style={styles.industryCardGhost} /> : null}
                  </View>
                ))}
              </View>
            ) : null}

            {stepKey === 'languages' ? (
              <View style={styles.genreWrap}>
                {LANGUAGES.map((language) => (
                    <Chip
                      key={language.code}
                      label={language.label}
                      active={languages.includes(language.code)}
                      haptic={false}
                      style={styles.chip}
                      onPress={() => toggleLanguage(language.code)}
                    />
                ))}
              </View>
            ) : null}

            {stepKey === 'genres' ? (
              <View style={styles.genreWrap}>
                {GENRES.map((genre) => (
                    <Chip
                      key={genre.id}
                      label={genre.name}
                      active={genres.includes(genre.id)}
                      haptic={false}
                      style={styles.chip}
                      onPress={() => toggleGenre(genre.id)}
                    />
                ))}
              </View>
            ) : null}

            {stepKey === 'moods' ? (
              <View style={styles.moodStep}>
                <View style={styles.genreWrap}>
                  {VIBES.map((mood) => (
                    <Chip
                      key={mood}
                      label={mood}
                      active={moods.includes(mood)}
                      haptic={false}
                      style={styles.chip}
                      onPress={() => toggleMood(mood)}
                    />
                  ))}
                </View>
                <Text style={styles.moodHint}>
                  Pick up to six. Mood Match lets you change this for a single evening later.
                </Text>
              </View>
            ) : null}

            {stepKey === 'directors' ? (
              <View style={styles.directorStep}>
                <View style={styles.searchBar}>
                  <Ionicons name="search" size={17} color={colors.textFaint} />
                  <TextInput
                    accessibilityLabel="Search directors"
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Search any director"
                    placeholderTextColor={colors.textFaint}
                    selectionColor={colors.gold}
                    autoCapitalize="words"
                    autoCorrect={false}
                    returnKeyType="search"
                    style={styles.searchInput}
                  />
                  {query.length ? (
                    <PressScale
                      accessibilityRole="button"
                      accessibilityLabel="Clear director search"
                      haptic="selection"
                      onPress={() => setQuery('')}
                      style={styles.clearSearch}>
                      <Ionicons name="close-circle" size={17} color={colors.textFaint} />
                    </PressScale>
                  ) : null}
                </View>

                {directors.length ? (
                  <View style={styles.selectedWrap}>
                    {directors.map((director) => (
                      <PressScale
                        key={director.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${director.name}`}
                        haptic="selection"
                        hitSlop={4}
                        onPress={() => toggleDirector(director)}
                        style={styles.selectedChip}>
                        <Text style={styles.selectedName}>{director.name}</Text>
                        <Ionicons name="close" size={13} color={colors.gold} />
                      </PressScale>
                    ))}
                  </View>
                ) : null}

                {!searchingDirectors ? (
                  <View style={styles.suggestionBlock}>
                    <Text style={styles.suggestionLabel}>Popular picks</Text>
                    <View style={styles.suggestionWrap}>
                      {suggestions.map((name) => (
                        <PressScale
                          key={name}
                          accessibilityRole="button"
                          accessibilityLabel={`Search ${name}`}
                          haptic="selection"
                          hitSlop={4}
                          onPress={() => setQuery(name)}
                          style={styles.suggestionChip}>
                          <Text style={styles.suggestionText}>{name}</Text>
                        </PressScale>
                      ))}
                    </View>
                  </View>
                ) : null}

                {searchingDirectors ? (
                  <View style={styles.resultList}>
                    {directorDebouncing || peopleQuery.isLoading ? (
                      <ActivityIndicator color={colors.gold} style={styles.peopleLoading} />
                    ) : peopleQuery.data?.people.length ? (
                      peopleQuery.data.people.map((person) => {
                        const active = directors.some(
                          (director) => director.id === person.id
                        );
                        return (
                          <PressScale
                            key={person.id}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => toggleDirector(person)}
                            style={[
                              styles.resultRow,
                              active && styles.resultRowActive,
                            ]}>
                            {person.profilePath ? (
                              <Image
                                source={{
                                  uri: posterUrl(person.profilePath, 'w185') ?? '',
                                }}
                                style={styles.resultAvatar}
                                contentFit="cover"
                                transition={200}
                                recyclingKey={`director-result:${person.id}`}
                              />
                            ) : (
                              <View style={[styles.resultAvatar, styles.avatarFallback]}>
                                <Ionicons name="person" size={18} color={colors.textFaint} />
                              </View>
                            )}
                            <View style={styles.resultText}>
                              <Text style={styles.resultName}>{person.name}</Text>
                              <Text style={styles.resultMeta} numberOfLines={1}>
                                {person.knownFor.length
                                  ? person.knownFor.join(' · ')
                                  : person.knownForDepartment || 'Film director'}
                              </Text>
                            </View>
                            <Ionicons
                              name={active ? 'checkmark-circle' : 'add-circle-outline'}
                              size={20}
                              color={active ? colors.gold : colors.textFaint}
                            />
                          </PressScale>
                        );
                      })
                    ) : peopleQuery.error ? (
                      <Text accessibilityLiveRegion="polite" style={styles.emptyPeople}>
                        Couldn’t search for people. {peopleQuery.error}
                      </Text>
                    ) : (
                      <Text style={styles.emptyPeople}>
                        No people found. Try another spelling.
                      </Text>
                    )}
                  </View>
                ) : null}
              </View>
            ) : null}

            {stepKey === 'films' && (
              <View style={styles.directorStep}>
                <View style={styles.searchBar}>
                  <Ionicons name="search" size={17} color={colors.textFaint} />
                  <TextInput
                    accessibilityLabel="Search films"
                    value={filmQuery}
                    onChangeText={setFilmQuery}
                    placeholder="Search films you love"
                    placeholderTextColor={colors.textFaint}
                    selectionColor={colors.gold}
                    autoCorrect={false}
                    returnKeyType="search"
                    style={styles.searchInput}
                  />
                </View>
                {!!starterFilms.length && (
                  <View style={styles.selectedWrap}>
                    {starterFilms.map((movie) => (
                      <PressScale
                        key={movie.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${movie.title}`}
                        haptic="selection"
                        hitSlop={4}
                        style={styles.selectedChip}
                        onPress={() => setStarterFilms((current) => current.filter(({ id }) => id !== movie.id))}>
                        <Text style={styles.selectedName}>{movie.title}</Text>
                        <Ionicons name="close" size={13} color={colors.gold} />
                      </PressScale>
                    ))}
                  </View>
                )}
                {filmLoading ? (
                  <ActivityIndicator color={colors.gold} style={styles.peopleLoading} />
                ) : (
                  <View style={styles.resultList}>
                    {starterChoices.slice(0, 8).map((movie) => {
                      const selected = starterFilms.some(({ id }) => id === movie.id);
                      return (
                        <PressScale
                          accessibilityRole="button"
                          accessibilityState={{ selected, disabled: !selected && starterFilms.length >= 50 }}
                          disabled={!selected && starterFilms.length >= 50}
                          key={movie.id}
                          onPress={() => setStarterFilms((current) => selected
                            ? current.filter(({ id }) => id !== movie.id) : [...current, movie])}
                          style={[styles.resultRow, selected && styles.resultRowActive]}>
                          <View style={styles.resultText}>
                            <Text style={styles.resultName}>{movie.title}</Text>
                            {!!movie.releaseDate && <Text style={styles.resultMeta}>{movie.releaseDate.slice(0, 4)}</Text>}
                          </View>
                          <Ionicons name={selected ? 'checkmark-circle' : 'add-circle-outline'}
                            size={20} color={selected ? colors.gold : colors.textFaint} />
                        </PressScale>
                      );
                    })}
                    {filmResults.error ? (
                      <Text accessibilityLiveRegion="polite" style={styles.emptyPeople}>
                        {starterChoices.length
                          ? 'Showing offline matches. Online search is unavailable.'
                          : 'Couldn’t search for films. Try again in a moment.'}
                      </Text>
                    ) : !starterChoices.length ? (
                      <Text style={styles.emptyPeople}>No films found. Try another title.</Text>
                    ) : null}
                  </View>
                )}
              </View>
            )}
            </Animated.View>

            <View style={styles.selectionNote}>
              <Text style={styles.selectionCount}>
                {stepKey === 'location'
                  ? countryLabel(country)
                  : stepKey === 'industries'
                    ? `${industries.length} selected`
                    : stepKey === 'languages'
                      ? `${languages.length} selected`
                      : stepKey === 'genres'
                        ? `${genres.length} selected`
                        : stepKey === 'moods'
                          ? `${moods.length} selected`
                          : stepKey === 'directors'
                            ? `${directors.length} selected`
                            : `${starterFilms.length} selected`}
              </Text>
              <Text style={styles.selectionHint}>Every step is optional</Text>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            {step > 0 ? (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Previous step"
                haptic="selection"
                hitSlop={4}
                onPress={() => {
                  setStepDirection(-1);
                  setStep((value) => value - 1);
                }}
                style={styles.backButton}>
                <Text style={styles.backText}>Back</Text>
              </PressScale>
            ) : null}
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={nextLabel}
              accessibilityState={{ busy: nextBusy, disabled: nextBusy }}
              haptic="selection"
              disabled={nextBusy}
              onPress={() => {
                if (!isFinalStep) {
                  setStepDirection(1);
                  setStep((value) => value + 1);
                } else {
                  void finish();
                }
              }}
              containerStyle={styles.ctaWrap}
              style={[styles.cta, nextBusy && styles.ctaDisabled]}>
              {nextBusy ? (
                <ActivityIndicator color={colors.ink} />
              ) : (
                <>
                  <Text style={styles.ctaText}>{nextLabel}</Text>
                  <Ionicons
                    name={isFinalStep ? 'checkmark' : 'arrow-forward'}
                    size={15}
                    color={colors.ink}
                  />
                </>
              )}
            </PressScale>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  flex: { flex: 1, width: '100%', maxWidth: 680, alignSelf: 'center' },
  safe: { flex: 1 },
  loadErrorTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 30,
    textAlign: 'center',
  },
  loadErrorBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 360,
  },
  loadErrorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadErrorButton: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadErrorButtonText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  loadingRoot: {
    flex: 1,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  brand: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1.2,
  },
  skipButton: { minHeight: 44, minWidth: 44, paddingHorizontal: spacing.sm, justifyContent: 'center' },
  skip: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    gap: spacing.xl,
  },
  progress: { gap: spacing.sm },
  progressHeading: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  progressRow: { flexDirection: 'row', gap: spacing.xs },
  progressBar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: colors.panelRaised },
  progressBarComplete: { backgroundColor: colors.goldBorderStrong },
  progressBarActive: { backgroundColor: colors.gold },
  progressLabel: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 12 },
  stepBody: { gap: spacing.xl },
  heading: { gap: spacing.sm },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 40,
    lineHeight: 43,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
    maxWidth: 460,
  },
  locationStep: { gap: 14 },
  locationCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  locationCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  locationIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldTint,
  },
  locationCountry: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 15,
  },
  locationButtonWrap: { alignSelf: 'flex-start' },
  locationButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.goldWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  locationButtonText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  locationMessage: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
  locationPrivacy: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 18,
  },
  countryList: {
    maxHeight: 300,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  countryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  countryRowActive: { backgroundColor: colors.goldWash },
  countryName: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  countryNameActive: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
  industryGrid: { gap: 10 },
  industryRow: { flexDirection: 'row', gap: 10 },
  industryCardWrap: { flex: 1 },
  industryCard: {
    minHeight: 68,
    borderRadius: radius.md,
    padding: 11,
    gap: 4,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  industryCardActive: {
    backgroundColor: colors.goldWash,
    borderColor: colors.goldBorderStrong,
  },
  industryCardGhost: { flex: 1 },
  industryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  industryLabel: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  selectedLabel: { color: colors.gold },
  industryDescription: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
  },
  selectedDescription: { color: colors.textSecondary },
  aiCard: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  aiHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  aiTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  aiHint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
  aiDisclosure: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 18,
  },
  aiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  aiInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    paddingHorizontal: 11,
    borderRadius: radius.md,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  aiButton: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  aiButtonDisabled: { opacity: 0.4 },
  aiButtonText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 11.5,
  },
  aiSummary: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 10.5,
    lineHeight: 15,
  },
  chip: { minHeight: 44 },
  genreWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  moodStep: { gap: 12 },
  moodHint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    lineHeight: 15,
  },
  directorStep: { gap: 14 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingLeft: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    minWidth: 0,
    paddingRight: spacing.md,
    paddingVertical: spacing.sm,
  },
  clearSearch: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  selectedWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  selectedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.goldWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  selectedName: {
    flexShrink: 1,
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  suggestionBlock: { gap: 8 },
  suggestionLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  suggestionWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  suggestionChip: {
    paddingHorizontal: 10,
    minHeight: 44,
    borderRadius: radius.pill,
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  suggestionText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10.5,
  },
  resultList: { gap: 8 },
  peopleLoading: { paddingVertical: 20 },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: spacing.md,
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  resultRowActive: {
    borderColor: colors.goldBorderStrong,
    backgroundColor: colors.goldWash,
  },
  resultAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.panelRaised,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultText: { flex: 1, gap: 2 },
  resultName: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
  resultMeta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10,
  },
  emptyPeople: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    padding: spacing.md,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    padding: 11,
    borderRadius: radius.md,
    backgroundColor: colors.dangerTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  errorText: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    flex: 1,
  },
  selectionNote: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  selectionCount: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  selectionHint: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  footer: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    backgroundColor: colors.ink,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  backButton: {
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  backText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  ctaWrap: { flex: 1 },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
  },
  ctaDisabled: { opacity: 0.4 },
  ctaText: {
    flexShrink: 1,
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'center',
  },
});
