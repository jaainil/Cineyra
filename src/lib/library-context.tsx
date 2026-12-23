import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';

import { api, subscribeToApiMutations } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { LibraryEntry, MediaKind, MovieSummary } from '@/types/movie';
import type { EpisodeProgressUpdate } from '@/types/tv';

type ActionResult =
  | { ok: true; entry: LibraryEntry | null }
  | { ok: false; needsAuth?: boolean; error?: string };

type MovieInput = Pick<MovieSummary, 'id' | 'title' | 'posterPath' | 'releaseDate'> & {
  mediaType?: MediaKind;
};

export function libraryKey(mediaType: MediaKind, id: number) {
  return `${mediaType}:${id}`;
}

type LibraryContextValue = {
  entries: Record<string, LibraryEntry>;
  isLoading: boolean;
  hasLoaded: boolean;
  /** Last library sync failure (null when the last sync succeeded). */
  loadError: string | null;
  getEntry: (movieId: number) => LibraryEntry | undefined;
  getEntryFor: (mediaType: MediaKind, id: number) => LibraryEntry | undefined;
  refresh: () => Promise<void>;
  refreshIfStale: () => Promise<void>;
  toggleWatchlist: (movie: MovieInput) => Promise<ActionResult>;
  toggleWatched: (movie: MovieInput) => Promise<ActionResult>;
  addToLibrary: (movie: MovieInput, status: 'watchlist' | 'watched') => Promise<ActionResult>;
  rate: (movie: MovieInput, rating: number | null) => Promise<ActionResult>;
  toggleFavorite: (movie: MovieInput) => Promise<ActionResult>;
};

const LibraryContext = createContext<LibraryContextValue | null>(null);
const emptyEntries: Record<string, LibraryEntry> = {};
const LIBRARY_FRESH_MS = 60_000;
type LibraryScope = { userId: string | undefined };
type LibraryRequest = {
  controller: AbortController;
  done: Promise<void>;
  patches?: Map<string, LibraryEntry | null>;
};
type LibrarySession = {
  scope: LibraryScope | null;
  request: LibraryRequest | null;
  revision: string | null;
  lastSyncedAt: number;
  pending: Set<string>;
};
function createSession(scope: LibraryScope | null): LibrarySession {
  return { scope, request: null, revision: null, lastSyncedAt: 0, pending: new Set() };
}

export function LibraryProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const userId = user?.id;
  const scope = useMemo(() => ({ userId }), [userId]);
  const operations = useRef<LibrarySession>(createSession(null));
  const [snapshot, setSnapshot] = useState({
    scope,
    entries: emptyEntries,
    isLoading: !!userId,
    hasLoaded: false,
    loadError: null as string | null,
  });
  const current = snapshot.scope === scope ? snapshot : null;
  const entries = current?.entries ?? emptyEntries;
  const isLoading = current?.isLoading ?? !!userId;
  const hasLoaded = current?.hasLoaded ?? false;
  const loadError = current?.loadError ?? null;

  const refresh = useCallback(async () => {
    const session = operations.current;
    if (session.scope !== scope || !scope.userId) return;
    if (session.request) return session.request.done;

    const controller = new AbortController();
    const requestedRevision = session.revision;
    const request: LibraryRequest = { controller, done: Promise.resolve() };
    session.request = request;
    const isCurrent = () => operations.current === session
      && session.scope === scope && session.request === request && !controller.signal.aborted;

    setSnapshot((previous) => ({
      scope,
      entries: previous.scope === scope ? previous.entries : emptyEntries,
      isLoading: true,
      hasLoaded: previous.scope === scope && previous.hasLoaded,
      loadError: null,
    }));

    request.done = (async () => {
      try {
        const map: Record<string, LibraryEntry> = {};
        let cursor: string | null = null;
        let pages = 0;
        let revision: string | null = null;
        do {
          const query: string = cursor
            ? `/api/library?limit=200&cursor=${encodeURIComponent(cursor)}`
            : `/api/library?limit=200&sync=1${requestedRevision ? '&revision=' + encodeURIComponent(requestedRevision) : ''}`;
          const data: { entries: LibraryEntry[]; nextCursor?: string | null; revision?: string; unchanged?: boolean } =
            await api(query, { signal: controller.signal });
          if (!isCurrent()) return;

          if (pages === 0) {
            revision = typeof data.revision === 'string' ? data.revision : null;
            if (data.unchanged && revision && revision === requestedRevision) {
              session.lastSyncedAt = Date.now();
              setSnapshot((previous) => previous.scope === scope
                ? { ...previous, isLoading: false, loadError: null } : previous);
              return;
            }
          }
          for (const entry of data.entries) map[libraryKey(entry.mediaType, entry.movieId)] = entry;
          cursor = typeof data.nextCursor === 'string' && data.nextCursor ? data.nextCursor : null;
          pages += 1;
        } while (cursor && pages < 100);
        if (!isCurrent()) return;
        if (cursor) throw new Error('Your library is too large to finish syncing in one pass.');
        if (request.patches) {
          for (const [key, entry] of request.patches) {
            if (entry) map[key] = entry;
            else delete map[key];
          }
        }
        session.revision = request.patches ? null : revision;
        session.lastSyncedAt = Date.now();
        setSnapshot({ scope, entries: map, isLoading: false, hasLoaded: true, loadError: null });
      } catch (error) {
        if (!isCurrent()) return;
        session.lastSyncedAt = 0;
        const loadError = error instanceof Error ? error.message : 'Could not sync your library.';
        setSnapshot((previous) => previous.scope === scope
          ? { ...previous, isLoading: false, loadError } : previous);
      } finally {
        if (session.request === request) session.request = null;
      }
    })();
    return request.done;
  }, [scope]);

  const refreshIfStale = useCallback(async () => {
    const session = operations.current;
    if (session.scope !== scope || !scope.userId) return;
    if (session.request) return session.request.done;
    if (session.lastSyncedAt && Date.now() - session.lastSyncedAt < LIBRARY_FRESH_MS) return;
    return refresh();
  }, [refresh, scope]);

  useEffect(() => {
    const session = createSession(scope);
    operations.current = session;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const unsubscribe = subscribeToApiMutations((path, result) => {
      if (operations.current !== session || session.scope !== scope) return;
      if (path === '/api/tv/progress' && result && typeof result === 'object' && 'entry' in result) {
        const { showId, entry } = result as EpisodeProgressUpdate;
        const key = libraryKey('tv', showId);
        const request = session.request;
        if (request) (request.patches ??= new Map()).set(key, entry);
        setSnapshot((previous) => {
          if (previous.scope !== scope || (!entry && !previous.entries[key])) return previous;
          const entries = { ...previous.entries };
          if (entry) entries[key] = entry;
          else delete entries[key];
          return { ...previous, entries };
        });
        session.revision = null;
        return;
      }
      const affectsEntries = path === '/api/tv/progress' || path === '/api/reviews'
        || /^\/api\/reviews\/[^/]+$/.test(path) && path !== '/api/reviews/like'
        || path === '/api/account/backfill'
        || (path === '/api/preferences' && !!(result as { starterFilmsSaved?: boolean } | null)?.starterFilmsSaved);
      if (!affectsEntries) return;
      // The old revision still describes our local snapshot. Keep it so a
      // no-op backfill or review edit can revalidate without downloading pages.
      session.lastSyncedAt = 0;
      if (session.request) {
        session.request.controller.abort();
        session.request = null;
        void refresh();
      }
    });
    return () => {
      unsubscribe();
      session.scope = null;
      session.request?.controller.abort();
      session.request = null;
    };
  }, [refresh, scope]);

  const getEntry = useCallback(
    (movieId: number) => entries[libraryKey('movie', movieId)],
    [entries]
  );

  const getEntryFor = useCallback(
    (mediaType: MediaKind, id: number) => entries[libraryKey(mediaType, id)],
    [entries]
  );

  const save = useCallback(
    async (
      movie: MovieInput,
      changes: {
        status: 'watchlist' | 'watched' | 'none';
        rating?: number | null;
        favorite?: boolean;
        preserveWatched?: boolean;
        tvManuallyWatched?: boolean;
      }
    ): Promise<ActionResult> => {
      const session = operations.current;
      if (!scope.userId || session.scope !== scope) return { ok: false, needsAuth: true };
      const key = libraryKey(movie.mediaType ?? 'movie', movie.id);
      if (session.pending.has(key)) return { ok: false, error: 'An update for this title is already saving.' };
      session.pending.add(key);

      try {
        const data = await api<{ entry: LibraryEntry | null }>('/api/library', {
          method: 'POST',
          body: {
            movieId: movie.id,
            mediaType: movie.mediaType ?? 'movie',
            title: movie.title,
            posterPath: movie.posterPath,
            releaseDate: movie.releaseDate,
            status: changes.status,
            rating: changes.rating,
            favorite: changes.favorite,
            preserveWatched: changes.preserveWatched,
            tvManuallyWatched: changes.tvManuallyWatched,
          },
        });

        if (session.scope !== scope) return { ok: false, needsAuth: true };
        // A completed write supersedes an older GET and invalidates its revision.
        const wasSyncing = !!session.request;
        session.request?.controller.abort();
        session.request = null;
        session.revision = null;
        setSnapshot((previous) => {
          if (previous.scope !== scope) return previous;
          const next = { ...previous.entries };
          if (data.entry) next[key] = data.entry;
          else delete next[key];
          return { ...previous, entries: next };
        });
        // Fetch the full library after a write supersedes an in-flight refresh.
        if (wasSyncing) void refresh();
        return { ok: true, entry: data.entry };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Could not update your library.',
        };
      } finally {
        session.pending.delete(key);
      }
    },
    [refresh, scope]
  );

  const toggleWatchlist = useCallback<LibraryContextValue['toggleWatchlist']>(
    async (movie) => {
      const current = getEntryFor(movie.mediaType ?? 'movie', movie.id);
      if (current?.status === 'watched') {
        return { ok: true, entry: current };
      }
      return save(movie, { status: current?.status === 'watchlist' ? 'none' : 'watchlist' });
    },
    [getEntryFor, save]
  );

  const toggleWatched = useCallback<LibraryContextValue['toggleWatched']>(
    async (movie) => {
      const current = getEntryFor(movie.mediaType ?? 'movie', movie.id);
      const manuallyWatched = current?.tvManuallyWatched ?? (current?.status === 'watched');
      return save(movie, {
        status: manuallyWatched ? 'watchlist' : 'watched',
        tvManuallyWatched: movie.mediaType === 'tv' ? !manuallyWatched : undefined,
      });
    },
    [getEntryFor, save]
  );

  const addToLibrary = useCallback<LibraryContextValue['addToLibrary']>(
    (movie, status) => save(movie, { status, preserveWatched: true }),
    [save]
  );

  const rate = useCallback<LibraryContextValue['rate']>(
    async (movie, rating) => {
      const current = getEntryFor(movie.mediaType ?? 'movie', movie.id);
      if (!current && rating === null) {
        return { ok: true, entry: null };
      }
      return save(movie, {
        status: current?.status === 'watched' || rating !== null ? 'watched' : 'watchlist',
        rating,
      });
    },
    [getEntryFor, save]
  );

  const toggleFavorite = useCallback<LibraryContextValue['toggleFavorite']>(
    async (movie) => {
      const current = getEntryFor(movie.mediaType ?? 'movie', movie.id);
      return save(movie, {
        status: current?.status ?? 'watchlist',
        favorite: !current?.favorite,
      });
    },
    [getEntryFor, save]
  );

  const value = useMemo<LibraryContextValue>(
    () => ({
      entries,
      isLoading,
      hasLoaded,
      loadError,
      getEntry,
      getEntryFor,
      refresh,
      refreshIfStale,
      toggleWatchlist,
      toggleWatched,
      addToLibrary,
      rate,
      toggleFavorite,
    }),
    [entries, isLoading, hasLoaded, loadError, getEntry, getEntryFor, refresh, refreshIfStale, toggleWatchlist, toggleWatched, addToLibrary, rate, toggleFavorite]
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary() {
  const value = useContext(LibraryContext);
  if (!value) throw new Error('useLibrary must be used inside <LibraryProvider>');
  return value;
}
