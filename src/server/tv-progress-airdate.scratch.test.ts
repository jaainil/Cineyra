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
    mockShow();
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
});
