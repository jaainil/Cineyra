import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createEpisodeStore } from '@/lib/episode-store';
import { createLibraryStore } from '@/lib/library-store';

const client = vi.hoisted(() => ({ api: vi.fn(), subscribeToApiMutations: vi.fn(() => () => {}) }));
vi.mock('@/lib/api', () => client);
vi.mock('@/lib/auth-client', () => ({ authSessionVersion: () => 1 }));

type Call = { path: string; body?: Record<string, unknown>; resolve: (value: unknown) => void; reject: (error: Error) => void };
let calls: Call[] = [];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  calls = [];
  client.api.mockImplementation((path: string, options?: { body?: Record<string, unknown> }) =>
    new Promise((resolve, reject) => calls.push({ path, body: options?.body, resolve, reject })));
});
afterEach(() => vi.clearAllMocks());

const film = { id: 7, title: 'Film', posterPath: null, releaseDate: '2020-01-01' };
const saved = (status: string) => ({ entry: { movieId: 7, mediaType: 'movie', status, favorite: false } });

async function readyLibrary() {
  const store = createLibraryStore('viewer');
  store.start();
  calls.shift()!.resolve({ entries: [], nextCursor: null });
  await settle();
  return { store, status: () => store.getState().entries['movie:7']?.status };
}

describe('library store', () => {
  it('shows a tap at once and sends fast taps in order', async () => {
    const { store, status } = await readyLibrary();
    const first = store.actions.toggleWatched(film);
    expect(status()).toBe('watched');
    const second = store.actions.toggleWatched(film);
    expect(status()).toBe('watchlist');
    await settle();
    expect(calls.map((call) => call.body?.status)).toEqual(['watched']);
    calls[0].resolve(saved('watched'));
    await first;
    expect(status()).toBe('watchlist');
    await settle();
    calls[1].resolve(saved('watchlist'));
    expect((await second).ok).toBe(true);
    expect(status()).toBe('watchlist');
  });

  it('rolls back to the last confirmed entry when saving fails', async () => {
    const { store, status } = await readyLibrary();
    const save = store.actions.toggleWatched(film);
    await settle();
    calls[0].reject(new Error('Offline'));
    expect(await save).toEqual({ ok: false, error: 'Offline' });
    expect(status()).toBeUndefined();
  });

  it('does not let an overlapping sync undo a tap', async () => {
    const { store, status } = await readyLibrary();
    void store.actions.refresh();
    void store.actions.toggleWatched(film);
    await settle();
    calls.find((call) => call.path.startsWith('/api/library?'))!.resolve({ entries: [], nextCursor: null });
    await settle();
    expect(status()).toBe('watched');
  });
});

describe('episode store', () => {
  const log = (episode: number) => ({ showId: 5, season: 1, episode, watchedAt: '2026-01-01T00:00:00Z' });

  async function readyEpisodes(watched: number[] = []) {
    const store = createEpisodeStore(5);
    const loading = store.load();
    calls.shift()!.resolve({ shows: [], episodes: watched.map(log) });
    await loading;
    return { store, watched: () => [...store.getState().logs.keys()].sort() };
  }

  it('combines taps made while saving and skips ones that cancel out', async () => {
    const { store, watched } = await readyEpisodes();
    for (const episode of [1, 2, 3, 4]) store.mark(1, [episode], true);
    store.mark(1, [4], false);
    expect(watched()).toEqual(['1:1', '1:2', '1:3']);
    expect(calls).toHaveLength(1);
    calls[0].resolve({ showId: 5, entry: null, episodes: [log(1)] });
    await settle();
    expect(calls).toHaveLength(2);
    expect(calls[1].body).toMatchObject({ season: 1, episode: 2, episodes: [2, 3], watched: true });
    calls[1].resolve({ showId: 5, entry: null, episodes: [log(2), log(3)] });
    await settle();
    expect(calls).toHaveLength(2);
    expect(watched()).toEqual(['1:1', '1:2', '1:3']);
  });

  it('restores confirmed progress and reports a failed save', async () => {
    const { store, watched } = await readyEpisodes([1]);
    store.mark(1, [1], false);
    expect(watched()).toEqual([]);
    calls[0].reject(new Error('Offline'));
    await settle();
    expect(watched()).toEqual(['1:1']);
    expect(store.getState().saveError).toBe('Offline');
  });
});
