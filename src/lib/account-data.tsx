import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import {
  createContext, useContext, useEffect, useMemo, useSyncExternalStore, type PropsWithChildren,
} from 'react';
import { AppState, Platform } from 'react-native';

import { backdropUrl, posterUrl } from '@/constants/tokens';
import { api, subscribeToApiMutations } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { PublicProfile, RecommendationFeed, TasteProfile } from '@/types/movie';

type AccountData = {
  profile: PublicProfile | null;
  profileLoading: boolean;
  profileError: string | null;
  recommendations: RecommendationFeed | null;
};

const empty: AccountData = {
  profile: null, profileLoading: false, profileError: null, recommendations: null,
};

function prepareLineup(feed: RecommendationFeed, previousHero?: number) {
  const rail = feed.rails[0];
  if (!feed.personalized || !feed.hero || !rail?.movies.length || !previousHero) return feed;
  const movies = [feed.hero, ...rail.movies, ...(feed.reserve ?? [])];
  if (movies.length < 2) return feed;
  // Keep a well-ranked hero, while bringing a different mix into the first rail.
  const found = movies.findIndex((movie, index) =>
    index > 0 && index < 4 && movie.id === previousHero
  );
  const heroIndex = movies[0].id === previousHero ? 1 : found >= 0 ? found : 0;
  const hero = movies[heroIndex];
  const rest = movies.filter((movie) => movie.id !== hero.id);
  if (!rest.length) return feed;
  const offset = (heroIndex * 4) % rest.length;
  const rotated = [...rest.slice(offset), ...rest.slice(0, offset)];
  const firstRail = rotated.slice(0, 11);
  const taken = new Set([hero.id, ...firstRail.map((movie) => movie.id)]);
  const otherRails = feed.rails.slice(1).map((item) => ({
    ...item,
    movies: item.movies.filter((movie) => !taken.has(movie.id)),
  })).filter((item) => item.movies.length >= 4);
  return {
    ...feed,
    hero,
    rails: [{ ...rail, movies: firstRail }, ...otherRails],
  };
}

type LineupSnapshot = { base: RecommendationFeed; next: RecommendationFeed; fetchedAt?: number };
const LINEUP_MAX_AGE = 30 * 60 * 1000;

function recommendationTaste(taste?: TasteProfile | null) {
  return JSON.stringify([
    taste?.country ?? 'IN',
    taste?.industries ?? [],
    taste?.languages ?? [],
    taste?.genres.map(({ id }) => id) ?? [],
    taste?.directors.map(({ id }) => id) ?? [],
    taste?.moods ?? [],
    taste?.discoveryLevel ?? 25,
  ]);
}

function createAccountStore(userId?: string) {
  let data = userId ? { ...empty, profileLoading: true } : empty;
  let active = false;
  let baseFeed: RecommendationFeed | null = null;
  let nextFeed: RecommendationFeed | null = null;
  let fetchedAt = 0;
  let profileVersion = 0;
  let profileRequests = 0;
  let feedVersion = 0;
  let profileTimer: ReturnType<typeof setTimeout> | undefined;
  let feedTimer: ReturnType<typeof setTimeout> | undefined;
  let feedRequest: { version: number; showNow: boolean; done: Promise<void> } | undefined;
  const subscribers = new Set<() => void>();

  function publish(changes: Partial<AccountData>) {
    data = { ...data, ...changes };
    subscribers.forEach((listener) => listener());
  }

  function storedFeed(snapshot?: LineupSnapshot): LineupSnapshot | null {
    const key = `cineyra.lineup.v3.${userId}`;
    try {
      if (Platform.OS === 'web') {
        // sessionStorage, not localStorage: the snapshot is taste-derived
        // personal data and must not outlive the browser session on a shared
        // device (a killed tab never runs the sign-out cleanup). It still
        // survives reloads within the tab, which is the UX we need.
        if (snapshot) sessionStorage.setItem(key, JSON.stringify(snapshot));
        else {
          // Purge any legacy localStorage copy from before this change.
          localStorage.removeItem(key);
          return JSON.parse(sessionStorage.getItem(key) ?? 'null') as LineupSnapshot | null;
        }
      } else {
        const file = new File(Paths.cache, key);
        if (snapshot) void Promise.resolve(file.write(JSON.stringify(snapshot))).catch(() => undefined);
        else if (file.exists) return JSON.parse(file.textSync()) as LineupSnapshot;
      }
    } catch {
      // A missing or evicted snapshot is handled by the session fetch.
    }
    return null;
  }

  function stage(feed: RecommendationFeed) {
    nextFeed = prepareLineup(feed, data.recommendations?.hero?.id);
    storedFeed({ base: feed, next: nextFeed, fetchedAt });
    const nextHero = nextFeed.hero;
    const backdrop = nextHero?.backdropPath
      ? backdropUrl(nextHero.backdropPath, 'w1280')
      : posterUrl(nextHero?.posterPath, 'w780');
    if (backdrop) void Image.prefetch(backdrop, 'disk').catch(() => {});
  }

  async function refreshProfile() {
    if (!active) return;
    const version = ++profileVersion;
    profileRequests++;
    try {
      const { profile } = await api<{ profile: PublicProfile }>('/api/profile');
      if (active && profileVersion === version) {
        publish({ profile, profileLoading: false, profileError: null });
        if (baseFeed && recommendationTaste(baseFeed.taste) !== recommendationTaste(profile.taste)) {
          onTasteChange();
        }
      }
    } catch {
      if (active && profileVersion === version) {
        publish({ profileLoading: false, profileError: 'Could not load your profile. Pull to refresh.' });
      }
    } finally {
      profileRequests--;
    }
  }

  async function refreshRecommendations(showNow = false) {
    if (!active) return;
    if (feedRequest?.version === feedVersion) {
      feedRequest.showNow ||= showNow;
      return feedRequest.done;
    }
    if (!showNow && fetchedAt && Date.now() - fetchedAt < LINEUP_MAX_AGE) return;
    const version = feedVersion;
    const request = {
      version,
      showNow,
      done: api<RecommendationFeed>('/api/recommendations', { timeoutMs: 30_000 }).then((feed) => {
        if (!active || feedVersion !== version) return;
        baseFeed = feed;
        fetchedAt = Date.now();
        // The first fetch and an explicit refresh may update the current session.
        if (!data.recommendations?.personalized || request.showNow) {
          publish({ recommendations: feed });
        }
        stage(feed);
      }).catch(() => {
        // Keep the last lineup when the network or recommendation service is unavailable.
      }).finally(() => {
        if (feedRequest === request) feedRequest = undefined;
      }),
    };
    feedRequest = request;
    return request.done;
  }

  function invalidateLineup() {
    feedVersion++;
    fetchedAt = 0;
    if (baseFeed && nextFeed) storedFeed({ base: baseFeed, next: nextFeed, fetchedAt });
    clearTimeout(feedTimer);
    // The rebuilt lineup is staged for later, so wait for a run of taps to end
    // rather than rebuilding it while the viewer is still logging titles.
    feedTimer = setTimeout(() => void refreshRecommendations(), 15_000);
  }

  function onTasteChange() {
    invalidateLineup();
  }

  function clearStoredFeed() {
    if (!userId) return;
    const key = `cineyra.lineup.v3.${userId}`;
    try {
      if (Platform.OS === 'web') {
        sessionStorage.removeItem(key);
        localStorage.removeItem(key);
      } else {
        const file = new File(Paths.cache, key);
        if (file.exists) void Promise.resolve(file.delete()).catch(() => undefined);
      }
    } catch {
      // Best-effort cleanup.
    }
  }

  function backfillDoneToday(): boolean {
    if (!userId) return true;
    const key = `cineyra.backfill.${userId}`;
    try {
      const today = new Date().toISOString().slice(0, 10);
      if (Platform.OS === 'web') return localStorage.getItem(key) === today;
      const file = new File(Paths.cache, key);
      return file.exists && file.textSync().trim() === today;
    } catch {
      return false;
    }
  }

  function markBackfillDone() {
    if (!userId) return;
    const key = `cineyra.backfill.${userId}`;
    const today = new Date().toISOString().slice(0, 10);
    try {
      if (Platform.OS === 'web') localStorage.setItem(key, today);
      else void Promise.resolve(new File(Paths.cache, key).write(today)).catch(() => undefined);
    } catch {
      // Best-effort.
    }
  }

  function start() {
    if (!userId) return;
    active = true;
    const cached = storedFeed();
    if (cached && Array.isArray(cached.next?.rails) && Array.isArray(cached.base?.rails)) {
      baseFeed = cached.base;
      fetchedAt = cached.fetchedAt ?? 0;
      publish({ recommendations: cached.next });
      stage(baseFeed);
    }
    void refreshProfile();
    const startupRecommendations = setTimeout(() => void refreshRecommendations(), 650);
    // Owner-only runtime backfill; public profile reads never trigger TMDB work.
    // Once per day per device: previously this fired on every cold start and
    // the server ran aggregate reads even when nothing was missing.
    const startupBackfill = setTimeout(() => {
      if (!active || backfillDoneToday()) return;
      void api('/api/account/backfill', { method: 'POST' })
        .then(() => {
          markBackfillDone();
          if (active) void refreshProfile();
        })
        .catch(() => undefined);
    }, 3500);

    const unsubscribe = subscribeToApiMutations((path, result) => {
      if (!active) return;
      if (path === '/api/profile') {
        profileVersion++;
        publish({ profile: (result as { profile: PublicProfile }).profile, profileError: null });
        return;
      }
      if (path === '/api/preferences') {
        const { preferences, starterFilmsSaved } = result as {
          preferences: TasteProfile;
          starterFilmsSaved?: boolean;
        };
        const before = data.profile?.taste ?? baseFeed?.taste;
        if (data.profile) {
          profileVersion++;
          publish({ profile: { ...data.profile, taste: preferences } });
          if (profileRequests && !profileTimer) void refreshProfile();
        } else {
          void refreshProfile();
        }
        if (starterFilmsSaved || recommendationTaste(before) !== recommendationTaste(preferences)) {
          onTasteChange();
        }
        return;
      }

      // A direct recommendation control should feel immediate; library and
      // review activity can keep the gentler staged refresh below.
      if (path === '/api/recommendations/feedback') {
        feedVersion++;
        fetchedAt = 0;
        clearTimeout(feedTimer);
        void refreshRecommendations(true);
        return;
      }

      const reviews = path === '/api/reviews' || /^\/api\/reviews\/[^/]+$/.test(path);
      const activity = path === '/api/library' || path === '/api/tv/progress' || reviews;
      if (!activity) return;
      if (path !== '/api/reviews/like') {
        profileVersion++;
        clearTimeout(profileTimer);
        profileTimer = setTimeout(() => {
          profileTimer = undefined;
          void refreshProfile();
        }, 1500);
      }
      if (path !== '/api/tv/progress') invalidateLineup();
    });

    let wasBackgrounded = AppState.currentState === 'background';
    const lifecycle = AppState.addEventListener('change', (state) => {
      if (state === 'background') wasBackgrounded = true;
      if (state !== 'active' || !wasBackgrounded) return;
      wasBackgrounded = false;
      if (nextFeed) {
        publish({ recommendations: nextFeed });
        if (baseFeed) stage(baseFeed);
      }
      void refreshRecommendations();
    });
    return () => {
      active = false;
      clearTimeout(startupRecommendations);
      clearTimeout(startupBackfill);
      clearStoredFeed();
      profileVersion++;
      feedVersion++;
      clearTimeout(profileTimer);
      clearTimeout(feedTimer);
      unsubscribe();
      lifecycle.remove();
    };
  }

  return {
    start,
    refreshProfile,
    refreshRecommendations,
    snapshot: () => data,
    subscribe: (listener: () => void) => {
      subscribers.add(listener);
      return () => { subscribers.delete(listener); };
    },
  };
}

const AccountContext = createContext<ReturnType<typeof createAccountStore> | null>(null);

export function AccountDataProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const userId = user?.id;
  const store = useMemo(() => createAccountStore(userId), [userId]);
  useEffect(() => store.start(), [store]);
  return <AccountContext.Provider value={store}>{children}</AccountContext.Provider>;
}

export function useAccountData() {
  const store = useContext(AccountContext);
  if (!store) throw new Error('Missing AccountDataProvider');
  const data = useSyncExternalStore(store.subscribe, store.snapshot, () => empty);
  return { ...data, refreshProfile: store.refreshProfile, refreshRecommendations: store.refreshRecommendations };
}
