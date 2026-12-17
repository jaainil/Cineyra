import { describe, expect, it } from 'vitest';

import {
  appendMorePage,
  createLoadMoreGate,
  discoverFilterKey,
  type DiscoverMoreState,
} from '@/lib/discover-race';
import type { SearchItem } from '@/types/movie';

function item(id: number): SearchItem {
  return {
    id,
    mediaType: 'movie',
    title: `Movie ${id}`,
    overview: '',
    posterPath: null,
    releaseDate: null,
    voteAverage: 0,
    voteCount: 0,
    genreIds: [],
    originalLanguage: 'en',
    popularity: 0,
  };
}

describe('discover filter identity', () => {
  it('changes whenever query, genre, sort, surface or account changes', () => {
    const base = {
      userId: 'u1',
      isSearching: false,
      debounced: '',
      genre: undefined,
      effectiveSort: 'popular',
    };
    const key = discoverFilterKey(base);
    expect(discoverFilterKey({ ...base })).toBe(key);
    expect(discoverFilterKey({ ...base, userId: 'u2' })).not.toBe(key);
    expect(discoverFilterKey({ ...base, isSearching: true, debounced: 'dune' })).not.toBe(key);
    expect(discoverFilterKey({ ...base, genre: 28 })).not.toBe(key);
    expect(discoverFilterKey({ ...base, effectiveSort: 'newest' })).not.toBe(key);
  });
});

describe('load-more race gate', () => {
  it('blocks duplicate requests for the same filter', () => {
    const gate = createLoadMoreGate();
    const first = gate.start('browse:dune');
    expect(first).not.toBeNull();
    expect(gate.start('browse:dune')).toBeNull();

    gate.finish('browse:dune', first!);
    expect(gate.isCurrent('browse:dune', first!)).toBe(false);
    expect(gate.start('browse:dune')).not.toBeNull();
  });

  it('invalidates in-flight requests when the filter changes', () => {
    const gate = createLoadMoreGate();
    const oldRequest = gate.start('search:dune')!;
    const newRequest = gate.start('search:arrival')!;
    expect(newRequest).not.toBe(oldRequest);
    expect(gate.isCurrent('search:dune', oldRequest)).toBe(false);
    expect(gate.isCurrent('search:arrival', newRequest)).toBe(true);

    // A stale completion must not clear the active request.
    gate.finish('search:dune', oldRequest);
    expect(gate.isCurrent('search:arrival', newRequest)).toBe(true);
    expect(gate.start('search:arrival')).toBeNull();
  });

  it('allows returning to a filter after a newer request superseded it', () => {
    const gate = createLoadMoreGate();
    const oldRequest = gate.start('a')!;
    const otherRequest = gate.start('b')!;
    const newA = gate.start('a');
    expect(newA).not.toBeNull();
    expect(newA).not.toBe(oldRequest);
    expect(gate.isCurrent('b', otherRequest)).toBe(false);
    expect(gate.isCurrent('a', newA!)).toBe(true);
  });
});

describe('appendMorePage', () => {
  const empty: DiscoverMoreState = { key: '', items: [], page: 1 };

  it('appends pages only for the matching filter and validates page numbers', () => {
    const page2 = appendMorePage(empty, 'search:dune', 2, {
      page: 2,
      results: [item(1), item(2)],
      totalPages: 3,
    });
    expect(page2).toMatchObject({ key: 'search:dune', page: 2, totalPages: 3 });
    expect(page2.items.map((entry) => entry.id)).toEqual([1, 2]);

    const page3 = appendMorePage(page2, 'search:dune', 3, {
      page: 3,
      results: [item(3)],
      totalPages: 3,
    });
    expect(page3.items.map((entry) => entry.id)).toEqual([1, 2, 3]);

    // A response for a different filter starts clean rather than mixing lists.
    const other = appendMorePage(page2, 'search:arrival', 2, {
      page: 2,
      results: [item(9)],
      totalPages: 2,
    });
    expect(other.items.map((entry) => entry.id)).toEqual([9]);
  });

  it('rejects payloads whose page does not match the requested page', () => {
    expect(() => appendMorePage(empty, 'key', 3, { page: 2, results: [] }))
      .toThrow('Could not load the requested page. Try again.');
  });
});
