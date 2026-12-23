import { useCallback, useEffect, useRef, useState } from 'react';

import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

type State<T> = {
  key: string;
  resource: string;
  data: T | null;
  error: string | null;
};

export function useApi<T>(
  path: string | null,
  options: { enabled?: boolean; scope?: string } = {}
) {
  const { user, isLoading: authLoading } = useAuth();
  const enabled = (options.enabled ?? true) && !authLoading;
  const resource = path && enabled ? JSON.stringify([path, user?.id, options.scope]) : '';
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<State<T>>({ key: '', resource: '', data: null, error: null });

  const key = resource ? JSON.stringify([resource, version]) : '';
  // Retain data during refresh only for the same resource and viewer.
  const data = resource && state.resource === resource ? state.data : null;
  const isLoading = !!path && (options.enabled ?? true)
    && (authLoading || (state.key !== key && data === null));

  const refresh = useCallback(() => setVersion((value) => value + 1), [setVersion]);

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
    refresh();
    if (!path || !enabled) return Promise.resolve();
    return new Promise<void>((resolve) => {
      waitersRef.current.push(resolve);
    });
  }, [path, enabled, refresh]);

  const activeRead = useRef<{ resource: string; controller: AbortController } | null>(null);
  const updateData = useCallback((update: (current: T) => T) => {
    if (!resource) return;
    // A read started before the write can contain older server state.
    const read = activeRead.current;
    if (read?.resource === resource) {
      read.controller.abort();
      flushWaiters();
    }
    setState((previous) => previous.resource === resource && previous.data !== null
      ? { ...previous, data: update(previous.data), error: null }
      : previous);
  }, [resource, flushWaiters]);

  useEffect(() => flushWaiters, [resource, flushWaiters]);

  useEffect(() => {
    if (!path || !resource) return;
    const controller = new AbortController();
    const read = { resource, controller };
    activeRead.current = read;

    api<T>(path, { signal: controller.signal })
      .then((nextData) => {
        if (controller.signal.aborted) return;
        setState({ key, resource, data: nextData, error: null });
        flushWaiters();
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          error instanceof ApiError ? error.message : 'Could not load this right now.';
        // Preserve previously loaded data on a failed refresh so the screen
        // doesn't go blank; `error` still surfaces for no-data states.
        setState((previous) => ({
          key,
          resource,
          data: previous.resource === resource ? previous.data : null,
          error: message,
        }));
        flushWaiters();
      })
      .finally(() => {
        if (activeRead.current === read) activeRead.current = null;
      });

    return () => controller.abort();
  }, [path, key, resource, flushWaiters]);

  return {
    data,
    error: key && state.key === key ? state.error : null,
    isLoading,
    refresh,
    refreshAndWait,
    updateData,
    setData: (nextData: T | null) => setState({ key, resource, data: nextData, error: null }),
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
