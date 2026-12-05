import { useEffect, type RefObject } from 'react';

type Scrollable = {
  scrollToOffset?: (params: { offset: number; animated?: boolean }) => void;
  scrollTo?: (params: { y: number; animated?: boolean }) => void;
};

const registry = new Map<string, () => void>();

/** Tabs register their scroll-to-top action here (custom tab bar invokes it). */
export function registerTabScrollToTop(name: string, scroll: () => void) {
  registry.set(name, scroll);
  return () => {
    if (registry.get(name) === scroll) registry.delete(name);
  };
}

export function scrollTabToTop(name: string) {
  registry.get(name)?.();
}

/** Standard hook: call with the screen's list/scroll ref. */
export function useTabScrollToTop(
  routeName: string,
  ref: RefObject<Scrollable | null>,
) {
  useEffect(() => {
    return registerTabScrollToTop(routeName, () => {
      const current = ref.current;
      if (!current) return;
      if (typeof current.scrollToOffset === 'function') {
        current.scrollToOffset({ offset: 0, animated: true });
      } else if (typeof current.scrollTo === 'function') {
        current.scrollTo({ y: 0, animated: true });
      }
    });
  }, [routeName, ref]);
}
