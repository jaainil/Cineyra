import { useCallback, useEffect, useState } from 'react';

import { api, ApiError } from '@/lib/api';

type State<T> = {
  key: string;
  data: T | null;
  error: string | null;
};

export function useApi<T>(
  path: string | null,
  options: { enabled?: boolean; scope?: string } = {}
) {
  const enabled = options.enabled ?? true;
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<State<T>>({ key: '', data: null, error: null });

  const key = path && enabled ? JSON.stringify([path, options.scope, version]) : '';
  const isLoading = !!path && enabled && state.key !== key;

  const refresh = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    if (!path || !enabled) return;
    let alive = true;

    api<T>(path)
      .then((data) => {
        if (alive) setState({ key, data, error: null });
      })
      .catch((error: unknown) => {
        if (!alive) return;
        const message =
          error instanceof ApiError ? error.message : 'Could not load this right now.';
        setState({ key, data: null, error: message });
      });

    return () => {
      alive = false;
    };
  }, [path, key, enabled]);

  return {
    data: key && state.key === key ? state.data : null,
    error: key && state.key === key ? state.error : null,
    isLoading,
    refresh,
    setData: (data: T | null) => setState({ key, data, error: null }),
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
