import {
  createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type PropsWithChildren,
} from 'react';

import { useAuth } from '@/lib/auth-context';
import {
  createLibraryStore, libraryKey, type LibraryState, type LibraryStore,
} from '@/lib/library-store';
import type { LibraryEntry, MediaKind } from '@/types/movie';

const LibraryContext = createContext<LibraryStore | null>(null);

export function LibraryProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const userId = user?.id;
  const store = useMemo(() => createLibraryStore(userId), [userId]);
  useEffect(() => store.start(), [store]);
  return <LibraryContext.Provider value={store}>{children}</LibraryContext.Provider>;
}

function useLibraryStore() {
  const store = useContext(LibraryContext);
  if (!store) throw new Error('useLibrary must be used inside <LibraryProvider>');
  return store;
}

/** Stable actions. Using only these never re-renders a component. */
export function useLibraryActions() {
  return useLibraryStore().actions;
}

/**
 * Re-renders only when the selected value changes. Select a primitive or an
 * existing entry; a selector that builds a new object would never settle.
 */
export function useLibrarySelector<T>(select: (state: LibraryState) => T): T {
  const store = useLibraryStore();
  const snapshot = () => select(store.getState());
  return useSyncExternalStore(store.subscribe, snapshot, snapshot);
}

/** One title's entry, so saving a film does not re-render every other poster. */
export function useLibraryEntry(mediaType: MediaKind, id: number): LibraryEntry | undefined {
  const key = libraryKey(mediaType, id);
  return useLibrarySelector(useCallback((state: LibraryState) => state.entries[key], [key]));
}

/** The whole library, for screens that list it. */
export function useLibrary() {
  const store = useLibraryStore();
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return { ...state, ...store.actions };
}
