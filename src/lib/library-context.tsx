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

import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { LibraryEntry, MediaKind, MovieSummary } from '@/types/movie';

type ActionResult =
  | { ok: true; entry: LibraryEntry | null }
  | { ok: false; needsAuth?: boolean; error?: string };

type MovieInput = Pick<MovieSummary, 'id' | 'title' | 'posterPath' | 'releaseDate'> & {
  runtime?: number;
  mediaType?: MediaKind;
};

export function libraryKey(mediaType: MediaKind, id: number) {
  return `${mediaType}:${id}`;
}

type LibraryContextValue = {
  entries: Record<string, LibraryEntry>;
  isLoading: boolean;
  /** Last library sync failure (null when the last sync succeeded). */
  loadError: string | null;
  getEntry: (movieId: number) => LibraryEntry | undefined;
  getEntryFor: (mediaType: MediaKind, id: number) => LibraryEntry | undefined;
  refresh: () => Promise<void>;
  toggleWatchlist: (movie: MovieInput) => Promise<ActionResult>;
  toggleWatched: (movie: MovieInput) => Promise<ActionResult>;
  addToLibrary: (movie: MovieInput, status: 'watchlist' | 'watched') => Promise<ActionResult>;
  rate: (movie: MovieInput, rating: number | null) => Promise<ActionResult>;
  toggleFavorite: (movie: MovieInput) => Promise<ActionResult>;
};

const LibraryContext = createContext<LibraryContextValue | null>(null);
const emptyEntries: Record<string, LibraryEntry> = {};

export function LibraryProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const userId = user?.id;
  const scope = useMemo(() => ({ userId }), [userId]);
  const operations = useRef({
    scope: null as typeof scope | null,
    version: 0,
    refreshing: false,
    pending: new Set<string>(),
  });
  const [snapshot, setSnapshot] = useState({
    scope,
    entries: emptyEntries,
    isLoading: !!userId,
    loadError: null as string | null,
  });
  const current = snapshot.scope === scope ? snapshot : null;
  const entries = current?.entries ?? emptyEntries;
  const isLoading = current?.isLoading ?? !!userId;
  const loadError = current?.loadError ?? null;

  const refresh = useCallback(async () => {
    const session = operations.current;
    if (session.scope !== scope) return;
    const version = ++session.version;
    setSnapshot((previous) => ({
      scope,
      entries: previous.scope === scope ? previous.entries : emptyEntries,
      isLoading: !!scope.userId,
      loadError: null,
    }));
    if (!scope.userId) return;
    session.refreshing = true;
    try {
      const map: Record<string, LibraryEntry> = {};
      let cursor: string | null = null;
      let pages = 0;
      do {
        const query: string = cursor
          ? `/api/library?limit=200&cursor=${encodeURIComponent(cursor)}`
          : '/api/library?limit=200';
        const data: { entries: LibraryEntry[]; nextCursor?: string | null } = await api(query);
        if (session.scope !== scope || version !== session.version) return;
        for (const entry of data.entries) map[libraryKey(entry.mediaType, entry.movieId)] = entry;
        cursor = typeof data.nextCursor === 'string' && data.nextCursor ? data.nextCursor : null;
        pages += 1;
      } while (cursor && pages < 100);
      if (session.scope !== scope || version !== session.version) return;
      setSnapshot({ scope, entries: map, isLoading: false, loadError: null });
    } catch (error) {
      if (session.scope !== scope || version !== session.version) return;
      const loadError = error instanceof Error ? error.message : 'Could not sync your library.';
      setSnapshot((previous) => previous.scope === scope
        ? { ...previous, isLoading: false, loadError }
        : previous);
    } finally {
      if (version === session.version) session.refreshing = false;
    }
  }, [scope]);

  useEffect(() => {
    const session = { scope, version: 0, refreshing: false, pending: new Set<string>() };
    operations.current = session;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    return () => { operations.current.scope = null; };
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
            runtime: movie.runtime && movie.runtime > 0 ? movie.runtime : undefined,
            status: changes.status,
            rating: changes.rating,
            favorite: changes.favorite,
            preserveWatched: changes.preserveWatched,
            tvManuallyWatched: changes.tvManuallyWatched,
          },
        });

        if (session.scope !== scope) return { ok: false, needsAuth: true };
        // Ignore any GET that began before this write completed.
        session.version += 1;
        setSnapshot((previous) => {
          if (previous.scope !== scope) return previous;
          const next = { ...previous.entries };
          if (data.entry) next[key] = data.entry;
          else delete next[key];
          return { ...previous, entries: next };
        });
        // Fetch the full library after a write supersedes an in-flight refresh.
        if (session.refreshing) void refresh();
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
      loadError,
      getEntry,
      getEntryFor,
      refresh,
      toggleWatchlist,
      toggleWatched,
      addToLibrary,
      rate,
      toggleFavorite,
    }),
    [entries, isLoading, loadError, getEntry, getEntryFor, refresh, toggleWatchlist, toggleWatched, addToLibrary, rate, toggleFavorite]
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary() {
  const value = useContext(LibraryContext);
  if (!value) throw new Error('useLibrary must be used inside <LibraryProvider>');
  return value;
}
