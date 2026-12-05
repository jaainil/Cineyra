import { useCallback, useEffect, useRef, useState } from 'react';

import { api, ApiError } from '@/lib/api';

type State<T> = {
  key: string;
  path: string;
  data: T | null;
  error: string | null;
};

export function useApi<T>(
  path: string | null,
  options: { enabled?: boolean; scope?: string } = {}
) {
  const enabled = options.enabled ?? true;
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<State<T>>({ key: '', path: '', data: null, error: null });

  const key = path && enabled ? JSON.stringify([path, options.scope, version]) : '';
  // Keep showing the previous payload while the same path revalidates (tab
  // focus, pull-to-refresh). Without this, every refresh nulled `data` and
  // screens replaced their whole list with a spinner, losing scroll place.
  const keepPrevious = !!path && state.path === path;
  const data = key && state.key === key ? state.data : keepPrevious ? state.data : null;
  const isLoading = !!path && enabled && state.key !== key && data === null;

  const refresh = useCallback(() => setVersion((value) => value + 1), []);

  // Pull-to-refresh helper: resolves when the refetch triggered by this call
  // settles (success or failure), so refresh spinners track real completion
  // instead of a hard-coded timer.
  const waitersRef = useRef<(() => void)[]>([]);
  const flushWaiters = useCallback(() => {
    const waiters = waitersRef.current;
    waitersRef.current = [];
    waiters.forEach((resolve) => resolve());
  }, []);
  const refreshAndWait = useCallback((): Promise<void> => {
    setVersion((value) => value + 1);
    if (!path || !enabled) return Promise.resolve();
    return new Promise<void>((resolve) => {
      waitersRef.current.push(resolve);
    });
  }, [path, enabled]);

  useEffect(() => {
    if (!path || !enabled) return;
    let alive = true;

    api<T>(path)
      .then((nextData) => {
        if (!alive) return;
        setState({ key, path, data: nextData, error: null });
        flushWaiters();
      })
      .catch((error: unknown) => {
        if (!alive) return;
        const message =
          error instanceof ApiError ? error.message : 'Could not load this right now.';
        // Preserve previously loaded data on a failed refresh so the screen
        // doesn't go blank; `error` still surfaces for no-data states.
        setState((previous) => ({
          key,
          path,
          data: previous.path === path ? previous.data : null,
          error: message,
        }));
        flushWaiters();
      });

    return () => {
      alive = false;
    };
  }, [path, key, enabled, flushWaiters]);

  return {
    data,
    error: key && state.key === key ? state.error : null,
    isLoading,
    refresh,
    refreshAndWait,
    setData: (nextData: T | null) => setState({ key, path: path ?? '', data: nextData, error: null }),
  };
}

export function useDebouncedValue<T>(value: T, delay = 350) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

/** Heuristic: useApi surfaces only the server's message string, not status. */
export function isNotFoundMessage(message: string | null | undefined): boolean {
  return !!message && /not found/i.test(message);
}
