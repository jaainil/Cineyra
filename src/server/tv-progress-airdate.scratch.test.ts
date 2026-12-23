/// <reference types="node" />
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST as postProgress } from '@/app/api/tv/progress+api';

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

const tmdb = vi.hoisted(() => ({ getSeason: vi.fn(), getShow: vi.fn() }));
vi.mock('@/server/tmdb', () => tmdb);
vi.mock('@/server/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => null) }));
vi.mock('@/server/auth', () => ({
  getUserId: vi.fn(async (request: Request) => request.headers.get('x-user')),
  unauthorized: vi.fn(() => Response.json({ error: 'Unauthorized' }, { status: 401 })),
}));

const viewer = '00000000-0000-4000-8000-000000000101';

beforeAll(async () => {
  await db.exec(`
    create schema neon_auth;
    create table neon_auth."user" (
      id uuid primary key, name text not null, email text not null,
      "emailVerified" boolean not null default true, "createdAt" timestamptz not null default now()
    );
  `);
  await db.query('insert into neon_auth."user" (id, name, email) values ($1, $2, $3)', [
    viewer, 'Viewer', 'viewer@example.test',
  ]);
  await db.exec(await readFile('db/schema.sql', 'utf8'));
  for (const file of (await readdir('db/migrations')).sort()) {
    await db.exec(await readFile(`db/migrations/${file}`, 'utf8'));
  }
}, 30_000);

beforeEach(async () => {
  vi.clearAllMocks();
  await db.query('delete from public.tv_episodes_watched where user_id = $1', [viewer]);
  await db.query('delete from public.entries where user_id = $1', [viewer]);
});

afterAll(() => db.close());

function post(body: Record<string, unknown>) {
  return postProgress(new Request('https://example.test/api/tv/progress', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user': viewer },
    body: JSON.stringify(body),
  }));
}

function mockShow() {
  tmdb.getShow.mockResolvedValue({
    id: 900, title: 'Unreleased Show', posterPath: '/x.jpg', releaseDate: '2027-01-01',
  });
}

describe('unaired episode marking', () => {
  it('rejects an individual episode that has not aired yet', async () => {
    mockShow();
    tmdb.getSeason.mockResolvedValue([
      { number: 1, title: 'E1', airDate: '2027-01-01', runtime: 50 },
      { number: 2, title: 'E2', airDate: '2027-01-08', runtime: 50 },
    ]);
    const response = await post({ id: 900, watched: true, season: 1, episode: 1 });
    expect(response.status).toBe(400);
    const rows = await db.query('select * from public.tv_episodes_watched where user_id = $1', [viewer]);
    expect(rows.rows).toHaveLength(0);
  });

  it('rejects an episode with no air date', async () => {
    mockShow();
    tmdb.getSeason.mockResolvedValue([{ number: 1, title: 'E1', airDate: null, runtime: 50 }]);
    const response = await post({ id: 900, watched: true, season: 1, episode: 1 });
    expect(response.status).toBe(400);
  });

  it('rejects a whole season where nothing has aired', async () => {
    mockShow();
    tmdb.getSeason.mockResolvedValue([
      { number: 1, title: 'E1', airDate: '2027-01-01', runtime: 50 },
      { number: 2, title: 'E2', airDate: null, runtime: 50 },
    ]);
    const response = await post({ id: 900, watched: true, season: 1 });
    expect(response.status).toBe(400);
  });

  it('marks only aired episodes for a mixed season', async () => {
    tmdb.getShow.mockResolvedValue({ id: 900, title: 'Airing Show', posterPath: '/x.jpg', releaseDate: '2020-01-01' });
    tmdb.getSeason.mockResolvedValue([
      { number: 1, title: 'E1', airDate: '2020-01-01', runtime: 50 },
      { number: 2, title: 'E2', airDate: '2027-01-01', runtime: 50 },
      { number: 3, title: 'E3', airDate: null, runtime: 50 },
    ]);
    const response = await post({ id: 900, watched: true, season: 1 });
    expect(response.status).toBe(200);
    const rows = await db.query('select episode from public.tv_episodes_watched where user_id = $1 order by episode', [viewer]);
    expect((rows.rows as { episode: number }[]).map((row) => row.episode)).toEqual([1]);
  });

  it('rejects the whole show, and aired specials, before the series premieres', async () => {
    tmdb.getShow.mockResolvedValue({
      id: 900, title: 'Unreleased Show', posterPath: '/x.jpg', releaseDate: '9999-01-01',
    });
    expect((await post({ id: 900, watched: true })).status).toBe(400);
    tmdb.getSeason.mockResolvedValue([{ number: 1, title: 'Teaser', airDate: '2020-01-01', runtime: 5 }]);
    expect((await post({ id: 900, watched: true, season: 0, episode: 1 })).status).toBe(400);
    const rows = await db.query('select * from public.entries where user_id = $1', [viewer]);
    expect(rows.rows).toHaveLength(0);
  });

  it('marks and unmarks a batch without touching other episodes', async () => {
    tmdb.getShow.mockResolvedValue({ id: 900, title: 'Show', posterPath: '/x.jpg', releaseDate: '2020-01-01' });
    tmdb.getSeason.mockResolvedValue([1, 2, 3, 4].map((number) => (
      { number, title: `E${number}`, airDate: number === 4 ? '9999-01-01' : '2020-01-01', runtime: 50 }
    )));
    const watched = async () => (await db.query<{ episode: number }>(
      'select episode from public.tv_episodes_watched where user_id = $1 order by episode', [viewer],
    )).rows.map((row) => row.episode);
    const base = { id: 900, season: 1, response: 'episode-update' };

    const marked = await post({ ...base, watched: true, episode: 1, episodes: [1, 3, 4] });
    expect(marked.status).toBe(200);
    expect((await marked.json()).episodes.map((log: { episode: number }) => log.episode).sort()).toEqual([1, 3]);
    expect(await watched()).toEqual([1, 3]);
    await post({ ...base, watched: true, episode: 2 });
    await post({ ...base, watched: false, episode: 1, episodes: [1, 2] });
    expect(await watched()).toEqual([3]);

    for (const episodes of [[], [0], ['1'], 'all']) {
      expect((await post({ ...base, watched: true, episodes })).status).toBe(400);
    }
  });

  it('repairs titles marked watched before release and leaves the rest alone', async () => {
    await db.query(`insert into public.entries (user_id, movie_id, media_type, title, release_date, status, watched_at, tv_manually_watched)
      values ($1, 1, 'tv', 'Upcoming', '9999-01-01', 'watched', now(), true),
             ($1, 2, 'tv', 'Released', '2020-01-01', 'watched', now(), true),
             ($1, 3, 'movie', 'Undated', null, 'watched', now(), false)`, [viewer]);
    await db.query(`insert into public.tv_episodes_watched (user_id, show_id, season, episode)
      values ($1, 1, 1, 1), ($1, 2, 1, 1)`, [viewer]);
    await db.exec(await readFile('db/migrations/0012_unwatch_unreleased.sql', 'utf8'));
    const entries = await db.query('select movie_id, status from public.entries where user_id = $1 order by movie_id', [viewer]);
    expect(entries.rows).toEqual([
      { movie_id: 1, status: 'watchlist' }, { movie_id: 2, status: 'watched' }, { movie_id: 3, status: 'watched' },
    ]);
    const episodes = await db.query('select show_id from public.tv_episodes_watched where user_id = $1', [viewer]);
    expect(episodes.rows).toEqual([{ show_id: 2 }]);
  });
});
