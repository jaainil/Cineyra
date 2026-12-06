import { useEffect, type RefObject } from 'react';
import { Platform } from 'react-native';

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

/** Web and Android reselect tabs through this callback; iOS scrolls natively. */
export function useTabScrollToTop(
  routeName: string,
  ref: RefObject<Scrollable | null>,
) {
  useEffect(() => {
    if (Platform.OS === 'ios') return;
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
