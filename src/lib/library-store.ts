import { api, subscribeToApiMutations } from '@/lib/api';
import type { LibraryEntry, MediaKind, MovieSummary } from '@/types/movie';
import type { EpisodeProgressUpdate } from '@/types/tv';

export type ActionResult =
  | { ok: true; entry: LibraryEntry | null }
  | { ok: false; needsAuth?: boolean; error?: string };

export type MovieInput = Pick<MovieSummary, 'id' | 'title' | 'posterPath' | 'releaseDate'> & {
  mediaType?: MediaKind;
};

export type LibraryState = {
  entries: Record<string, LibraryEntry>;
  isLoading: boolean;
  hasLoaded: boolean;
  /** Last library sync failure (null when the last sync succeeded). */
  loadError: string | null;
};

type Changes = {
  status: 'watchlist' | 'watched' | 'none';
  rating?: number | null;
  favorite?: boolean;
  preserveWatched?: boolean;
  tvManuallyWatched?: boolean;
};

type LibraryPage = {
  entries: LibraryEntry[];
  nextCursor?: string | null;
  revision?: string;
  unchanged?: boolean;
};

const LIBRARY_FRESH_MS = 60_000;

export function libraryKey(mediaType: MediaKind, id: number) {
  return `${mediaType}:${id}`;
}

/** What the entry should look like once the server accepts these changes. */
function predictEntry(current: LibraryEntry | undefined, movie: MovieInput, changes: Changes): LibraryEntry | null {
  if (changes.status === 'none') return null;
  const now = new Date().toISOString();
  const mediaType = movie.mediaType ?? 'movie';
  const keepWatched = changes.preserveWatched && current?.status === 'watched';
  const status = keepWatched ? 'watched' : changes.status;
  return {
    id: current?.id ?? 0,
    movieId: movie.id,
    mediaType,
    title: movie.title,
    posterPath: movie.posterPath ?? current?.posterPath ?? null,
    releaseDate: movie.releaseDate ?? current?.releaseDate ?? null,
    status,
    ...(mediaType === 'tv'
      ? { tvManuallyWatched: changes.tvManuallyWatched ?? current?.tvManuallyWatched ?? status === 'watched' }
      : {}),
    rating: changes.rating !== undefined ? changes.rating : current?.rating ?? null,
    favorite: changes.favorite ?? current?.favorite ?? false,
    watchedAt: status === 'watched' ? current?.watchedAt ?? now : null,
    runtime: current?.runtime ?? null,
    updatedAt: now,
  };
}

/**
 * One viewer's library. Taps update the state at once; requests for the same
 * title are then sent in tap order and a failed one rolls back to the last
 * entry the server confirmed.
 */
export function createLibraryStore(userId: string | undefined) {
  let state: LibraryState = { entries: {}, isLoading: !!userId, hasLoaded: false, loadError: null };
  let active = false;
  let revision: string | null = null;
  let lastSyncedAt = 0;
  let request: { controller: AbortController; done: Promise<void> } | null = null;
  const listeners = new Set<() => void>();
  const writes = new Map<string, {
    confirmed: LibraryEntry | undefined;
    tail: Promise<unknown>;
    count: number;
  }>();

  function publish(changes: Partial<LibraryState>) {
    state = { ...state, ...changes };
    listeners.forEach((listener) => listener());
  }

  function setEntry(key: string, entry: LibraryEntry | null | undefined) {
    if (state.entries[key] === (entry ?? undefined)) return;
    const entries = { ...state.entries };
    if (entry) entries[key] = entry;
    else delete entries[key];
    publish({ entries });
  }

  function cancelRequest() {
    const wasSyncing = !!request;
    request?.controller.abort();
    request = null;
    return wasSyncing;
  }

  async function refresh(): Promise<void> {
    if (!active || !userId) return;
    if (request) return request.done;
    const controller = new AbortController();
    const requestedRevision = revision;
    const current = { controller, done: Promise.resolve() };
    request = current;
    const isCurrent = () => active && request === current;
    publish({ isLoading: true, loadError: null });

    current.done = (async () => {
      try {
        const entries: Record<string, LibraryEntry> = {};
        let cursor: string | null = null;
        let nextRevision: string | null = null;
        let pages = 0;
        do {
          const query: string = cursor
            ? `/api/library?limit=200&cursor=${encodeURIComponent(cursor)}`
            : `/api/library?limit=200&sync=1${requestedRevision ? '&revision=' + encodeURIComponent(requestedRevision) : ''}`;
          const page: LibraryPage = await api(query, { signal: controller.signal });
          if (!isCurrent()) return;
          if (pages === 0) {
            nextRevision = typeof page.revision === 'string' ? page.revision : null;
            if (page.unchanged && nextRevision && nextRevision === requestedRevision) {
              lastSyncedAt = Date.now();
              publish({ isLoading: false, loadError: null });
              return;
            }
          }
          for (const entry of page.entries) entries[libraryKey(entry.mediaType, entry.movieId)] = entry;
          cursor = typeof page.nextCursor === 'string' && page.nextCursor ? page.nextCursor : null;
          pages += 1;
        } while (cursor && pages < 100);
        if (cursor) throw new Error('Your library is too large to finish syncing in one pass.');

        // Titles with a write in flight keep what the viewer just chose.
        for (const [key, write] of writes) {
          write.confirmed = entries[key];
          const shown = state.entries[key];
          if (shown) entries[key] = shown;
          else delete entries[key];
        }
        revision = writes.size ? null : nextRevision;
        lastSyncedAt = Date.now();
        publish({ entries, isLoading: false, hasLoaded: true, loadError: null });
      } catch (error) {
        if (!isCurrent()) return;
        lastSyncedAt = 0;
        publish({
          isLoading: false,
          loadError: error instanceof Error ? error.message : 'Could not sync your library.',
        });
      } finally {
        if (request === current) request = null;
      }
    })();
    return current.done;
  }

  async function refreshIfStale() {
    if (request) return request.done;
    if (lastSyncedAt && Date.now() - lastSyncedAt < LIBRARY_FRESH_MS) return;
    return refresh();
  }

  async function save(movie: MovieInput, changes: Changes): Promise<ActionResult> {
    if (!active || !userId) return { ok: false, needsAuth: true };
    const mediaType = movie.mediaType ?? 'movie';
    const key = libraryKey(mediaType, movie.id);
    const write = writes.get(key) ?? { confirmed: state.entries[key], tail: Promise.resolve(), count: 0 };
    writes.set(key, write);
    write.count += 1;
    setEntry(key, predictEntry(state.entries[key], movie, changes));

    const run = write.tail.then(async (): Promise<ActionResult> => {
      if (!active) return { ok: false, needsAuth: true };
      try {
        const data = await api<{ entry: LibraryEntry | null }>('/api/library', {
          method: 'POST',
          body: {
            movieId: movie.id,
            mediaType,
            title: movie.title,
            posterPath: movie.posterPath,
            releaseDate: movie.releaseDate,
            ...changes,
          },
        });
        write.confirmed = data.entry ?? undefined;
        return { ok: true, entry: data.entry };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Could not update your library.',
        };
      }
    });
    write.tail = run;
    const result = await run;
    write.count -= 1;
    if (!write.count) writes.delete(key);
    if (!active) return { ok: false, needsAuth: true };
    // A later tap on this title already shows its own result.
    if (!write.count) setEntry(key, write.confirmed);
    if (result.ok) {
      // A read that started before this write can hold older server state.
      revision = null;
      if (cancelRequest()) void refresh();
    }
    return result;
  }

  function entryOf(movie: MovieInput) {
    return state.entries[libraryKey(movie.mediaType ?? 'movie', movie.id)];
  }

  function onMutation(path: string, result: unknown) {
    if (!active) return;
    if (path === '/api/tv/progress' && result && typeof result === 'object' && 'entry' in result) {
      const { showId, entry } = result as EpisodeProgressUpdate;
      const key = libraryKey('tv', showId);
      const write = writes.get(key);
      if (write) write.confirmed = entry ?? undefined;
      else setEntry(key, entry);
      revision = null;
      if (cancelRequest()) void refresh();
      return;
    }
    const affectsEntries = path === '/api/tv/progress' || path === '/api/reviews'
      || (/^\/api\/reviews\/[^/]+$/.test(path) && path !== '/api/reviews/like')
      || path === '/api/account/backfill'
      || (path === '/api/preferences' && !!(result as { starterFilmsSaved?: boolean } | null)?.starterFilmsSaved);
    if (!affectsEntries) return;
    // The old revision still describes our local snapshot. Keep it so a
    // no-op backfill or review edit can revalidate without downloading pages.
    lastSyncedAt = 0;
    if (cancelRequest()) void refresh();
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    start() {
      active = true;
      const unsubscribe = subscribeToApiMutations(onMutation);
      void refresh();
      return () => {
        active = false;
        unsubscribe();
        cancelRequest();
      };
    },
    actions: {
      refresh,
      refreshIfStale,
      async toggleWatchlist(movie: MovieInput): Promise<ActionResult> {
        const current = entryOf(movie);
        if (current?.status === 'watched') return { ok: true, entry: current };
        return save(movie, { status: current ? 'none' : 'watchlist' });
      },
      toggleWatched(movie: MovieInput): Promise<ActionResult> {
        const current = entryOf(movie);
        const watched = current?.tvManuallyWatched ?? (current?.status === 'watched');
        return save(movie, {
          status: watched ? 'watchlist' : 'watched',
          tvManuallyWatched: movie.mediaType === 'tv' ? !watched : undefined,
        });
      },
      toggleFavorite(movie: MovieInput): Promise<ActionResult> {
        const current = entryOf(movie);
        return save(movie, { status: current?.status ?? 'watchlist', favorite: !current?.favorite });
      },
    },
  };
}

export type LibraryStore = ReturnType<typeof createLibraryStore>;
