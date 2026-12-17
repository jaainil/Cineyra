import type { SearchItem } from '@/types/movie';

export type DiscoverFilterInput = {
  userId: string | null | undefined;
  isSearching: boolean;
  debounced: string;
  genre: number | undefined;
  effectiveSort: string;
};

export type DiscoverMoreState = {
  key: string;
  items: SearchItem[];
  page: number;
  totalPages?: number;
};

/**
 * Stable identity for the current search/browse view. Every async pagination
 * result is tagged with this key so a response that arrives after the user
 * changed query, genre, sort or account can never be merged into the new view.
 */
export function discoverFilterKey(input: DiscoverFilterInput): string {
  return JSON.stringify([
    input.userId ?? null,
    input.isSearching ? 'search' : 'browse',
    input.debounced,
    input.genre ?? null,
    input.effectiveSort,
  ]);
}

/**
 * Blocks concurrent load-more requests for the same filter while allowing a
 * request for a newly selected filter to start immediately. Each request gets
 * a sequence token; stale completions are ignored by both the UI and helpers.
 */
export function createLoadMoreGate() {
  let sequence = 0;
  let activeKey: string | null = null;
  let activeRequest: number | null = null;

  return {
    start(key: string): number | null {
      if (activeKey !== key) {
        activeKey = key;
        activeRequest = null;
      }
      if (activeRequest !== null) return null;
      sequence += 1;
      activeRequest = sequence;
      return activeRequest;
    },
    isCurrent(key: string, requestId: number): boolean {
      return activeKey === key && activeRequest === requestId;
    },
    finish(key: string, requestId: number): void {
      if (activeKey === key && activeRequest === requestId) activeRequest = null;
    },
  };
}

export function appendMorePage(
  current: DiscoverMoreState,
  key: string,
  nextPage: number,
  payload: { page?: unknown; results?: unknown; totalPages?: unknown }
): DiscoverMoreState {
  if (payload.page !== nextPage) {
    throw new Error('Could not load the requested page. Try again.');
  }
  const previous = current.key === key ? current.items : [];
  const results = Array.isArray(payload.results) ? (payload.results as SearchItem[]) : [];
  return {
    key,
    items: [...previous, ...results],
    page: nextPage,
    totalPages: typeof payload.totalPages === 'number' ? payload.totalPages : current.key === key ? current.totalPages : undefined,
  };
}
