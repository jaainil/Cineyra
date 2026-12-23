/// <reference types="node" />
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { UpstreamError } from '@/server/http-error';
import { GET as getProgress, POST as postProgress } from '@/app/api/tv/progress+api';
import { POST as postImpressions } from '@/app/api/recommendations/impressions+api';
import {
  recordFeedImpressionReceipt,
  resetImpressionReceiptsForTests,
} from '@/server/recommendation-impressions';
import { getTvProgressPage } from '@/server/tv-progress';
import type { RecommendationFeed, RecommendationMovie } from '@/types/movie';

const db = new PGlite({ extensions: { pg_trgm } });

vi.mock('@/server/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/server/db')>();
  function sql(parts: TemplateStringsArray, ...params: unknown[]) {
    const text = parts.reduce((query, part, i) => query + (i ? `$${i}` : '') + part, '');
    const run = async (client: Pick<PGlite, 'query'>) => (await client.query(text, params)).rows;
    return {
      run,
      then: (resolve: (rows: unknown[]) => void, reject: (error: unknown) => void) =>
        run(db).then(resolve, reject),
    };
  }
  return {
    ...original,
    getSql: () => Object.assign(sql, {
      transaction: (queries: ReturnType<typeof sql>[]) =>
        db.transaction(async (tx) => {
          const results = [];
          for (const query of queries) results.push(await query.run(tx));
          return results;
        }),
    }),
  };
});

const tmdb = vi.hoisted(() => ({
  getSeason: vi.fn(),
  getShow: vi.fn(),
}));

vi.mock('@/server/tmdb', () => tmdb);

vi.mock('@/server/rate-limit', () => ({
  enforceRateLimit: vi.fn(async () => null),
}));

vi.mock('@/server/auth', () => ({
  getUserId: vi.fn(async (request: Request) => request.headers.get('x-user')),
  unauthorized: vi.fn(() => Response.json({ error: 'Unauthorized' }, { status: 401 })),
}));

const viewer = '00000000-0000-4000-8000-000000000101';
const other = '00000000-0000-4000-8000-000000000102';

beforeAll(async () => {
  await db.exec(`
    create schema neon_auth;
    create table neon_auth."user" (
      id uuid primary key, name text not null, email text not null,
      "emailVerified" boolean not null default true, "createdAt" timestamptz not null default now()
    );
  `);
  await db.query('insert into neon_auth."user" (id, name, email) values ($1, $2, $3), ($4, $5, $6)', [
    viewer, 'Viewer', 'viewer@example.test', other, 'Other', 'other@example.test',
  ]);
  await db.exec(await readFile('db/schema.sql', 'utf8'));
  for (const file of (await readdir('db/migrations')).sort()) {
    await db.exec(await readFile(`db/migrations/${file}`, 'utf8'));
  }
}, 30_000);

beforeEach(async () => {
  vi.clearAllMocks();
  resetImpressionReceiptsForTests();
});

afterAll(() => db.close());

function progressRequest(query: string, user: string | null = viewer) {
  return new Request(`https://example.test/api/tv/progress${query}`, {
    headers: user ? { 'x-user': user } : {},
  });
}

async function seedTvProgress() {
  await db.query('delete from public.tv_episodes_watched where user_id = $1', [viewer]);
  await db.query("delete from public.entries where user_id = $1 and media_type = 'tv'", [viewer]);
  await db.query(`
    insert into public.entries (user_id, movie_id, media_type, title, poster_path, release_date, status, watched_at, updated_at)
    values
      ($1, 101, 'tv', 'Show 101', '/101.jpg', '2020-01-01', 'watched', '2020-01-05T12:00:00Z', '2020-01-05T12:00:00Z'),
      ($1, 202, 'tv', 'Show 202', '/202.jpg', '2021-01-01', 'watched', '2021-01-05T12:00:00Z', '2021-01-05T12:00:00Z')
  `, [viewer]);
  await db.query(`
    insert into public.tv_episodes_watched (user_id, show_id, season, episode, watched_at)
    values
      ($1, 101, 1, 1, '2020-01-01T12:00:00Z'),
      ($1, 101, 1, 2, '2020-01-02T12:00:00Z'),
      ($1, 101, 1, 3, '2020-01-03T12:00:00Z'),
      ($1, 202, 1, 1, '2021-01-01T12:00:00Z'),
      ($1, 202, 2, 1, '2021-01-02T12:00:00Z')
  `, [viewer]);
}

describe('TV progress scoping and pagination', () => {
  it('scopes reads to one show and returns bounded pages with nextOffset', async () => {
    await seedTvProgress();

    const scoped = await getTvProgressPage(viewer, { showId: 101 });
    expect(scoped.shows.map((show) => show.id)).toEqual([101]);
    expect(scoped.episodes).toHaveLength(3);
    expect(scoped.episodes.every((episode) => episode.showId === 101)).toBe(true);
    expect(scoped.nextOffset).toBeNull();

    const first = await getTvProgressPage(viewer, { showId: 101, limit: 2 });
    expect(first.episodes.map((episode) => episode.episode)).toEqual([3, 2]);
    expect(first.nextOffset).toBe(2);

    const second = await getTvProgressPage(viewer, { showId: 101, limit: 2, offset: 2 });
    expect(second.episodes.map((episode) => episode.episode)).toEqual([1]);
    expect(second.nextOffset).toBeNull();

    const all = await getTvProgressPage(viewer, { limit: 3 });
    expect(all.shows.map((show) => show.id).sort()).toEqual([101, 202]);
    expect(all.episodes).toHaveLength(3);
    expect(all.nextOffset).toBe(3);
    const rest = await getTvProgressPage(viewer, { limit: 3, offset: 3 });
    expect(rest.episodes).toHaveLength(2);
    expect(rest.nextOffset).toBeNull();
  });

  it('validates scoped GET parameters and returns only the requested show', async () => {
    await seedTvProgress();
    const response = await getProgress(progressRequest('?showId=101&limit=2'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.shows.map((show: { id: number }) => show.id)).toEqual([101]);
    expect(body.episodes).toHaveLength(2);
    expect(body.episodes.every((episode: { showId: number }) => episode.showId === 101)).toBe(true);
    expect(body.nextOffset).toBe(2);

    const page2 = await getProgress(progressRequest('?showId=101&limit=2&offset=2'));
    expect(page2.status).toBe(200);
    expect((await page2.json()).nextOffset).toBeNull();

    for (const query of [
      '?showId=abc', '?showId=0', '?limit=0', '?limit=2001', '?limit=1.5', '?offset=-1', '?offset=abc',
    ]) {
      expect((await getProgress(progressRequest(query))).status).toBe(400);
    }
    expect((await getProgress(progressRequest('', null))).status).toBe(401);

    const empty = await getProgress(progressRequest('?showId=999'));
    expect(empty.status).toBe(200);
    expect(await empty.json()).toMatchObject({ shows: [], episodes: [], nextOffset: null });
  });

  it('scopes POST responses to the updated show and keeps 404 vs 503 distinct', async () => {
    await seedTvProgress();
    tmdb.getSeason.mockResolvedValueOnce([
      { number: 1, title: 'S2 E1', airDate: '2022-01-01', overview: '', stillPath: null },
    ]);
    tmdb.getShow.mockResolvedValueOnce({
      id: 101, title: 'Show 101', posterPath: '/101.jpg', releaseDate: '2020-01-01',
    });

    const response = await postProgress(new Request('https://example.test/api/tv/progress', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user': viewer },
      body: JSON.stringify({ id: 101, watched: true, season: 2, episode: 1, watchedOn: '2022-01-02' }),
    }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.shows.map((show: { id: number }) => show.id)).toEqual([101]);
    expect(body.episodes.every((episode: { showId: number }) => episode.showId === 101)).toBe(true);
    expect(body.episodes.some((episode: { season: number; episode: number }) =>
      episode.season === 2 && episode.episode === 1)).toBe(true);

    tmdb.getSeason.mockResolvedValueOnce(null);
    const missingSeason = await postProgress(new Request('https://example.test/api/tv/progress', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user': viewer },
      body: JSON.stringify({ id: 101, watched: true, season: 99 }),
    }));
    expect(missingSeason.status).toBe(404);

    tmdb.getSeason.mockRejectedValueOnce(new UpstreamError('tmdb', 'TMDB 503', 503));
    const outage = await postProgress(new Request('https://example.test/api/tv/progress', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user': viewer },
      body: JSON.stringify({ id: 101, watched: true, season: 2 }),
    }));
    expect(outage.status).toBe(503);
    expect(outage.headers.get('retry-after')).toBe('5');
  });

  it('returns only the changed episode and its Library entry for the compact response', async () => {
    await seedTvProgress();
    tmdb.getSeason.mockResolvedValueOnce([
      { number: 1, title: 'S2 E1', airDate: '2022-01-01', runtime: 40 },
      { number: 2, title: 'S2 E2', airDate: '9999-01-01', runtime: 40 },
    ]);
    tmdb.getShow.mockResolvedValueOnce({
      id: 101, title: 'Show 101', posterPath: '/101.jpg', releaseDate: '2020-01-01',
    });
    const update = (body: object) => postProgress(new Request('https://example.test/api/tv/progress', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user': viewer },
      body: JSON.stringify({ id: 101, response: 'episode-update', ...body }),
    }));

    const marked = await update({ watched: true, season: 2 });
    expect(marked.status).toBe(200);
    expect(await marked.json()).toEqual({
      showId: 101,
      entry: expect.objectContaining({ movieId: 101, status: 'watched', tvManuallyWatched: false }),
      episodes: [expect.objectContaining({ showId: 101, season: 2, episode: 1 })],
    });

    const removed = await update({ watched: false, season: 2, episode: 1 });
    expect(await removed.json()).toMatchObject({ entry: { status: 'watched' }, episodes: [] });
    const last = await update({ watched: false, season: 1 });
    expect(await last.json()).toMatchObject({
      entry: { status: 'watchlist', watchedAt: null }, episodes: [],
    });
  });

  it('accepts a UTC+14 local watch date but never stores a future timestamp', async () => {
    await seedTvProgress();
    const now = new Date('2026-12-16T20:00:00.000Z'); // 01:30 on 17 Dec in IST
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(now);
      tmdb.getSeason.mockResolvedValueOnce([
        { number: 1, title: 'E1', airDate: '2026-12-17', overview: '', stillPath: null },
      ]);
      tmdb.getShow.mockResolvedValueOnce({
        id: 101, title: 'Show 101', posterPath: '/101.jpg', releaseDate: '2020-01-01',
      });

      const response = await postProgress(new Request('https://example.test/api/tv/progress', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-user': viewer },
        body: JSON.stringify({ id: 101, watched: true, season: 3, episode: 1, watchedOn: '2026-12-17' }),
      }));
      expect(response.status).toBe(200);
      const body = await response.json();
      const logged = body.episodes.find(
        (episode: { season: number; episode: number }) => episode.season === 3 && episode.episode === 1
      );
      expect(logged).toBeTruthy();
      expect(Date.parse(logged.watchedAt)).toBeLessThanOrEqual(now.getTime());

      const beyond = await postProgress(new Request('https://example.test/api/tv/progress', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-user': viewer },
        body: JSON.stringify({ id: 101, watched: true, season: 3, episode: 1, watchedOn: '2026-12-18' }),
      }));
      expect(beyond.status).toBe(400);
    } finally {
      vi.useRealTimers();
    }
  });
});

function movie(id: number): RecommendationMovie {
  return {
    id,
    mediaType: 'movie',
    title: `Movie ${id}`,
    overview: '',
    posterPath: null,
    backdropPath: null,
    releaseDate: null,
    voteAverage: 0,
    voteCount: 0,
    genreIds: [],
    originalLanguage: 'en',
    popularity: 0,
  };
}

function feed(overrides: Partial<RecommendationFeed> = {}): RecommendationFeed {
  return {
    personalized: true,
    modelVersion: 'v1-test',
    requestId: 'rec_route_impressions',
    hero: movie(1),
    rails: [{ key: 'for-you', title: 'For you', movies: [movie(1), movie(2), movie(3)] }],
    reserve: [],
    taste: null,
    tasteDna: null,
    ...overrides,
  } as RecommendationFeed;
}

function impressionRequest(body: unknown, user: string | null = viewer) {
  return new Request('https://example.test/api/recommendations/impressions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(user ? { 'x-user': user } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe('recommendation impressions route', () => {
  it('inserts validated impressions once and rejects unknown or invalid payloads', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await db.query('delete from public.recommendation_impressions where user_id = $1', [viewer]);
    await recordFeedImpressionReceipt(viewer, feed());

    const validBody = {
      requestId: 'rec_route_impressions',
      modelVersion: 'v1-test',
      rails: [
        { key: 'home:hero', movieIds: [1] },
        { key: 'home:for-you', movieIds: [2, 3] },
      ],
    };
    const first = await postImpressions(impressionRequest(validBody));
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true });
    // Replaying the same valid payload is idempotent.
    expect((await postImpressions(impressionRequest(validBody))).status).toBe(200);

    const rows = await db.query(`
      select movie_id, rail_key, position, model_version
      from public.recommendation_impressions
      where user_id = $1 and request_id = $2
      order by rail_key, position
    `, [viewer, validBody.requestId]);
    expect(rows.rows).toEqual([
      { movie_id: 2, rail_key: 'home:for-you', position: 0, model_version: 'v1-test' },
      { movie_id: 3, rail_key: 'home:for-you', position: 1, model_version: 'v1-test' },
      { movie_id: 1, rail_key: 'home:hero', position: 0, model_version: 'v1-test' },
    ]);

    const unknown = await postImpressions(impressionRequest({
      ...validBody,
      requestId: 'rec_unknown_request',
    }));
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({ code: 'invalid_impressions' });

    const reordered = await postImpressions(impressionRequest({
      ...validBody,
      rails: [{ key: 'home:for-you', movieIds: [3, 2] }],
    }));
    expect(reordered.status).toBe(400);
    expect(await reordered.json()).toMatchObject({ code: 'invalid_impressions' });

    const foreign = await postImpressions(impressionRequest(validBody, other));
    expect(foreign.status).toBe(400);
    expect(await foreign.json()).toMatchObject({ code: 'invalid_impressions' });

    const { rows: afterInvalid } = await db.query(`
      select count(*)::int as count from public.recommendation_impressions where user_id = $1
    `, [viewer]);
    expect(afterInvalid).toEqual([{ count: 3 }]);
  });
});
