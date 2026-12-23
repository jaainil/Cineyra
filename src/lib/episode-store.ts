import { api } from '@/lib/api';
import { authSessionVersion } from '@/lib/auth-client';
import type { EpisodeProgressUpdate, ShowProgress } from '@/types/tv';

export type EpisodeState = {
  /** Watched time by `season:episode`, including taps that are still saving. */
  logs: ReadonlyMap<string, string>;
  loaded: boolean;
  loadError: string;
  saveError: string;
};

/** Matches the server's limit for one write. */
const MAX_BATCH = 500;

export function episodeKey(season: number, episode: number) {
  return `${season}:${episode}`;
}

/**
 * Episode progress for one series and viewer. The first tap is sent at once;
 * taps made while it is saving are combined into the next request, so marking
 * ten episodes quickly costs about two writes instead of ten.
 */
export function createEpisodeStore(showId: number) {
  let state: EpisodeState = { logs: new Map(), loaded: false, loadError: '', saveError: '' };
  let confirmed = new Map<string, string>();
  /** Latest choice per episode that has not been sent; null means unwatched. */
  const wanted = new Map<string, { season: number; episode: number; watchedAt: string | null }>();
  let sending: { season: number; episode: number; watchedAt: string | null }[] = [];
  let flushing = false;
  let writes = 0;
  let loading: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  function publish(changes: Partial<EpisodeState> = {}) {
    const logs = new Map(confirmed);
    for (const { season, episode, watchedAt } of [...sending, ...wanted.values()]) {
      const key = episodeKey(season, episode);
      if (!watchedAt) logs.delete(key);
      else if (!logs.has(key)) logs.set(key, watchedAt);
    }
    state = { ...state, ...changes, logs };
    listeners.forEach((listener) => listener());
  }

  function load(): Promise<void> {
    if (loading) return loading;
    const writesAtStart = writes;
    if (state.loadError) publish({ loadError: '' });
    loading = api<ShowProgress>(`/api/tv/progress?showId=${showId}&limit=2000`)
      .then((progress) => {
        // A read that overlapped a write can hold older server state.
        if (state.loaded && (flushing || writes !== writesAtStart)) return;
        confirmed = new Map(progress.episodes.map((log) => [episodeKey(log.season, log.episode), log.watchedAt]));
        publish({ loaded: true, loadError: '' });
      })
      .catch((error: unknown) => {
        // Keep showing known progress when only a background refresh fails.
        if (state.loaded) return;
        publish({ loadError: error instanceof Error ? error.message : 'Could not load your progress.' });
      })
      .finally(() => { loading = null; });
    return loading;
  }

  function nextBatch() {
    for (const [key, item] of wanted) {
      // Marked and unmarked before it was ever sent: nothing to save.
      if (confirmed.has(key) === !!item.watchedAt) wanted.delete(key);
    }
    const first = wanted.values().next().value;
    if (!first) return [];
    const batch = [...wanted.values()]
      .filter((item) => item.season === first.season && !item.watchedAt === !first.watchedAt)
      .slice(0, MAX_BATCH);
    for (const item of batch) wanted.delete(episodeKey(item.season, item.episode));
    return batch;
  }

  async function flush() {
    if (flushing) return;
    flushing = true;
    const session = authSessionVersion();
    try {
      for (sending = nextBatch(); sending.length; sending = nextBatch()) {
        if (authSessionVersion() !== session) {
          wanted.clear();
          return;
        }
        const { season, watchedAt } = sending[0];
        const episodes = sending.map((item) => item.episode);
        let saveError = '';
        try {
          const result = await api<EpisodeProgressUpdate>('/api/tv/progress', {
            method: 'POST',
            body: {
              id: showId,
              season,
              episode: episodes[0],
              ...(episodes.length > 1 ? { episodes } : {}),
              watched: !!watchedAt,
              response: 'episode-update',
            },
          });
          if (!watchedAt) for (const episode of episodes) confirmed.delete(episodeKey(season, episode));
          for (const log of result.episodes) confirmed.set(episodeKey(log.season, log.episode), log.watchedAt);
        } catch (error) {
          saveError = error instanceof Error ? error.message : 'Unable to update progress.';
        }
        writes += 1;
        sending = [];
        publish(saveError ? { saveError } : {});
      }
    } finally {
      sending = [];
      flushing = false;
      publish();
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load,
    mark(season: number, episodes: number[], watched: boolean) {
      if (!state.loaded || !episodes.length) return;
      const watchedAt = watched ? new Date().toISOString() : null;
      for (const episode of episodes) {
        const key = episodeKey(season, episode);
        // Re-insert so requests follow the order of the latest taps.
        wanted.delete(key);
        wanted.set(key, { season, episode, watchedAt });
      }
      publish({ saveError: '' });
      void flush();
    },
  };
}

export type EpisodeStore = ReturnType<typeof createEpisodeStore>;
