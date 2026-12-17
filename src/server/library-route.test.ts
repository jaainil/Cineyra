import { afterEach, describe, expect, it, vi } from 'vitest';

import { GET, POST } from '@/app/api/library+api';

const auth = vi.hoisted(() => ({
  getUserId: vi.fn(async () => '00000000-0000-4000-8000-000000000001'),
  unauthorized: vi.fn(() => Response.json({ error: 'Unauthorized' }, { status: 401 })),
}));
const rateLimit = vi.hoisted(() => ({
  enforceRateLimit: vi.fn(async () => null),
}));
const community = vi.hoisted(() => ({
  decodeLibraryCursor: vi.fn(),
  deleteEntry: vi.fn(),
  ensureProfile: vi.fn(async () => undefined),
  getLibrary: vi.fn(async () => []),
  getLibraryPage: vi.fn(async () => ({ entries: [], nextCursor: null })),
  getLibraryRevision: vi.fn(async () => 'revision-a'),
  saveEntry: vi.fn(),
}));
const recommendations = vi.hoisted(() => ({
  invalidateRecommendations: vi.fn(async () => undefined),
}));
const tmdb = vi.hoisted(() => ({
  resolveCatalogTitle: vi.fn(),
}));

vi.mock('@/server/auth', () => auth);
vi.mock('@/server/rate-limit', () => rateLimit);
vi.mock('@/server/community', () => community);
vi.mock('@/server/recommendations', () => recommendations);
vi.mock('@/server/tmdb', () => tmdb);

function post(body: unknown) {
  return POST(new Request('https://example.test/api/library', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-request-id': 'req-library' },
    body: JSON.stringify(body),
  }));
}

const savedEntry = {
  id: 1,
  movieId: 550,
  mediaType: 'movie',
  title: 'Canonical film',
  status: 'watched',
};

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('library save runtime verification', () => {
  it('ignores client metadata and persists the canonical TMDB runtime/title', async () => {
    tmdb.resolveCatalogTitle.mockResolvedValueOnce({
      title: 'Canonical film',
      posterPath: '/canonical.jpg',
      releaseDate: '2024-02-03',
      runtime: 142,
    });
    community.saveEntry.mockResolvedValueOnce(savedEntry);

    const response = await post({
      movieId: 550,
      mediaType: 'movie',
      title: 'Spoofed title',
      posterPath: '/spoof.jpg',
      releaseDate: '9999-12-31',
      runtime: 9999,
      status: 'watched',
    });

    expect(response.status).toBe(200);
    expect(tmdb.resolveCatalogTitle).toHaveBeenCalledWith('movie', 550);
    expect(community.saveEntry).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000001',
      expect.objectContaining({
        movieId: 550,
        mediaType: 'movie',
        title: 'Canonical film',
        posterPath: '/canonical.jpg',
        releaseDate: '2024-02-03',
        runtime: 142,
        status: 'watched',
      })
    );
    expect(community.saveEntry.mock.calls[0][1].runtime).not.toBe(9999);
  });

  it('keeps runtime unset when TMDB cannot verify it, even for watched movies', async () => {
    tmdb.resolveCatalogTitle.mockResolvedValueOnce(null);
    community.saveEntry.mockResolvedValueOnce(savedEntry);

    const response = await post({
      movieId: 550,
      mediaType: 'movie',
      title: 'Client fallback title',
      releaseDate: '2024-03-04',
      runtime: 9999,
      status: 'watched',
    });

    expect(response.status).toBe(200);
    expect(community.saveEntry).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000001',
      expect.objectContaining({
        title: 'Client fallback title',
        releaseDate: '2024-03-04',
        runtime: null,
      })
    );
  });

  it('never stores a runtime for TV entries', async () => {
    tmdb.resolveCatalogTitle.mockResolvedValueOnce({
      title: 'Canonical show',
      posterPath: '/show.jpg',
      releaseDate: '2020-01-01',
      runtime: null,
    });
    community.saveEntry.mockResolvedValueOnce({ ...savedEntry, mediaType: 'tv' });

    const response = await post({
      movieId: 1399,
      mediaType: 'tv',
      title: 'Show',
      runtime: 60,
      status: 'watchlist',
    });

    expect(response.status).toBe(200);
    expect(community.saveEntry).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ mediaType: 'tv', runtime: null })
    );
  });

  it('classifies database outages as retryable 503s', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    tmdb.resolveCatalogTitle.mockResolvedValueOnce(null);
    community.saveEntry.mockRejectedValueOnce(
      Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
    );

    const response = await post({
      movieId: 550,
      mediaType: 'movie',
      title: 'Film',
      status: 'watchlist',
    });

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('5');
    expect(await response.json()).toMatchObject({ code: 'service_unavailable' });
  });
});

describe('conditional library synchronization', () => {
  it('returns unchanged without fetching pages when the revision matches', async () => {
    const response = await GET(new Request('https://example.test/api/library?limit=200&sync=1&revision=revision-a'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ unchanged: true, revision: 'revision-a', entries: [] });
    expect(community.getLibraryPage).not.toHaveBeenCalled();
  });

  it('fetches the first page when the revision differs', async () => {
    const response = await GET(new Request('https://example.test/api/library?limit=200&sync=1&revision=old'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ revision: 'revision-a', entries: [], nextCursor: null });
    expect(community.getLibraryPage).toHaveBeenCalledTimes(1);
  });

  it('preserves the original response for legacy clients', async () => {
    const response = await GET(new Request('https://example.test/api/library?limit=200'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ entries: [], nextCursor: null });
    expect(community.getLibraryRevision).not.toHaveBeenCalled();
  });
});
