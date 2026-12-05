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

export function LibraryProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const [entries, setEntries] = useState<Record<string, LibraryEntry>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const mutationVersion = useRef(0);

  const refresh = useCallback(async () => {
    if (!user) {
      mutationVersion.current += 1;
      setEntries({});
      setLoadError(null);
      return;
    }
    const version = mutationVersion.current;
    setIsLoading(true);
    try {
      const data = await api<{ entries: LibraryEntry[] }>('/api/library');
      // Don't let an in-flight GET overwrite a newer local mutation.
      if (version !== mutationVersion.current) return;
      const map: Record<string, LibraryEntry> = {};
      for (const entry of data.entries) map[libraryKey(entry.mediaType, entry.movieId)] = entry;
      setEntries(map);
      setLoadError(null);
    } catch (error) {
      // Keep the last known library on transient failures, but record the
      // failure so screens with nothing cached can offer a retry instead of
      // presenting an empty library as truth.
      setLoadError(error instanceof Error ? error.message : 'Could not sync your library.');
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    // Re-hydrate the library whenever the Neon session user changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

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
      if (!user) return { ok: false, needsAuth: true };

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

        mutationVersion.current += 1;
        setEntries((previous) => {
          const next = { ...previous };
          const key = libraryKey(data.entry?.mediaType ?? movie.mediaType ?? 'movie', movie.id);
          if (data.entry) next[key] = data.entry;
          else delete next[key];
          return next;
        });
        return { ok: true, entry: data.entry };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Could not update your library.',
        };
      }
    },
    [user]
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
