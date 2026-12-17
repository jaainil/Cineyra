/// <reference types="node" />
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const db = new PGlite({ extensions: { pg_trgm } });
const [alice, bob, stranger] = [
  '00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000103',
];

async function as(userId: string | null, admin = false) {
  await db.exec('reset role');
  await db.query("select set_config('app.user_id', $1, false)", [userId ?? '']);
  await db.query("select set_config('app.admin', $1, false)", [admin ? 'true' : 'false']);
  await db.exec('set role cineyra_app');
}

async function rows(query: string, params: unknown[] = []) {
  return (await db.query(query, params)).rows as Record<string, unknown>[];
}

beforeAll(async () => {
  await db.exec(`
    create schema neon_auth;
    create table neon_auth."user" (
      id uuid primary key, name text not null, email text not null,
      "emailVerified" boolean not null default true, "createdAt" timestamptz not null default now()
    );
  `);
  for (const [id, name] of [[alice, 'Alice'], [bob, 'Bob'], [stranger, 'Stranger']]) {
    await db.query('insert into neon_auth."user" (id, name, email) values ($1, $2, $3)', [
      id, name, `${name.toLowerCase()}@example.test`,
    ]);
  }
  await db.exec(await readFile('db/schema.sql', 'utf8'));
  for (const file of (await readdir('db/migrations')).sort()) {
    await db.exec(await readFile(`db/migrations/${file}`, 'utf8'));
  }

  await db.exec(`
    insert into public.profiles (id, username, display_name) values
      ('${alice}', 'alice', 'Alice'),
      ('${bob}', 'bob', 'Bob'),
      ('${stranger}', 'stranger', 'Stranger')
    on conflict (id) do update set
      username = excluded.username,
      display_name = excluded.display_name;
    insert into public.user_settings (user_id, profile_visibility) values
      ('${alice}', 'public'),
      ('${bob}', 'private');
    insert into public.entries (user_id, movie_id, title, status, favorite) values
      ('${alice}', 1, 'Alice favorite', 'watched', true),
      ('${bob}', 2, 'Bob secret favorite', 'watched', true);
    insert into public.reviews (user_id, movie_id, title, rating, body, status) values
      ('${alice}', 1, 'Alice film', 8, 'Public review', 'published'),
      ('${bob}', 2, 'Bob film', 9, 'Private review', 'published');
    insert into public.reports (reporter_id, review_id, reason) values
      ('${alice}', 1, 'other');
  `);
  await db.exec(await readFile('db/rls.sql', 'utf8'));
}, 30_000);

afterAll(async () => {
  await db.exec('reset role');
  await db.close();
});

describe('row-level security', () => {
  it('hides another user’s private profile, entries and reviews from a signed-in reader', async () => {
    await as(alice);
    expect(await rows('select username from public.profiles order by username'))
      .toEqual([{ username: 'alice' }, { username: 'stranger' }]);
    expect(await rows('select user_id, title from public.entries order by movie_id'))
      .toEqual([{ user_id: alice, title: 'Alice favorite' }]);
    expect(await rows('select user_id, body from public.reviews order by movie_id'))
      .toEqual([{ user_id: alice, body: 'Public review' }]);
    expect(await rows('select user_id from public.user_settings order by user_id'))
      .toEqual([{ user_id: alice }]);
  });

  it('blocks cross-account writes and reads of another account’s rows', async () => {
    await as(alice);
    expect(await rows(
      "update public.entries set title = 'hijacked' where user_id = $1::uuid returning id",
      [bob]
    )).toEqual([]);
    await expect(db.query(
      `insert into public.entries (user_id, movie_id, title, status)
       values ($1::uuid, 99, 'Forged', 'watchlist')`,
      [bob]
    )).rejects.toThrow();
    expect(await rows('select id from public.reports where reporter_id = $1::uuid', [bob])).toEqual([]);
    expect(await rows('select id from public.notifications where user_id = $1::uuid', [bob])).toEqual([]);
  });

  it('lets the owner access their own private data and lets admins read reported context', async () => {
    await as(bob);
    expect(await rows('select title from public.entries order by movie_id')).toEqual([
      { title: 'Alice favorite' }, { title: 'Bob secret favorite' },
    ]);
    expect(await rows('select body from public.reviews order by movie_id')).toEqual([
      { body: 'Public review' }, { body: 'Private review' },
    ]);

    await as(stranger, true);
    expect(await rows('select username from public.profiles order by username')).toEqual([
      { username: 'alice' }, { username: 'bob' }, { username: 'stranger' },
    ]);
    expect(await rows('select reporter_id from public.reports')).toEqual([{ reporter_id: alice }]);
  });

  it('exposes only public profiles to anonymous readers', async () => {
    await as(null);
    expect(await rows('select username from public.profiles order by username'))
      .toEqual([{ username: 'alice' }, { username: 'stranger' }]);
    expect(await rows('select user_id from public.entries order by movie_id'))
      .toEqual([{ user_id: alice }]);
  });
});
