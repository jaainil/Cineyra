import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

/**
 * Refreshes a screen when it regains focus, without duplicating the fetch that
 * already happens on mount or when the underlying resource key (user/scope)
 * changes.
 *
 * `useApi` and the shared account/library contexts fetch on mount and whenever
 * their resource key changes. A plain focus effect therefore fires a second,
 * identical request on first paint and on every auth/scope change. This hook
 * skips exactly those runs and only refreshes on a later re-focus. Callers that
 * have side data not owned by a mount fetch should load that on mount too.
 */
export function useRefreshOnFocus(refresh: () => void, resourceKey?: string | number | null) {
  const hasFocused = useRef(false);
  const previousKey = useRef(resourceKey);
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useFocusEffect(
    useCallback(() => {
      const keyChanged = previousKey.current !== resourceKey;
      previousKey.current = resourceKey;
      if (!hasFocused.current) {
        hasFocused.current = true;
        return;
      }
      // The querying layer already refetches when its resource key changes.
      if (keyChanged) return;
      refreshRef.current();
    }, [resourceKey])
  );
}
