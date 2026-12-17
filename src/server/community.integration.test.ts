/// <reference types="node" />
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { deleteAccount, exportAccount } from '@/server/account';
import {
  clearNotifications, deleteEntry, getLibrary, getMovieReviews, getMovieStats, getNotifications,
  respondToTag, saveEntry, saveReview, setReviewLike,
} from '@/server/community';
import { reportContent, setBlock } from '@/server/moderation';
import { getCommunityFeatures, getRecommendationExclusions, getRecommendationInputs } from '@/server/recommendation-data';
import { materializeReleaseReminders } from '@/server/release-reminders';
import { saveSettings } from '@/server/settings';
import { removeTvEpisodes, saveTvProgress } from '@/server/tv-progress';

const db = new PGlite({ extensions: { pg_trgm } });

// Keep route SQL and transaction grouping real; only replace the network transport.
vi.mock('@/server/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/server/db')>();
  function sql(parts: TemplateStringsArray, ...params: unknown[]) {
    const text = parts.reduce((query, part, i) => query + (i ? `$${i}` : '') + part, '');
    const run = async (client: Pick<PGlite, 'query'>) => (await client.query(text, params)).rows;
    return { run, then: (resolve: (rows: unknown[]) => void, reject: (error: unknown) => void) => run(db).then(resolve, reject) };
  }
  return {
    ...original,
    getSql: () => Object.assign(sql, {
      transaction: (queries: ReturnType<typeof sql>[]) => db.transaction(async (tx) => {
        const results = [];
        for (const query of queries) results.push(await query.run(tx));
        return results;
      }),
    }),
  };
});

const users = Array.from({ length: 6 }, (_, i) => `00000000-0000-4000-8000-00000000000${i + 1}`);
const [author, viewer] = users as [string, string, ...string[]];

beforeAll(async () => {
  // The managed auth schema is represented by just the columns the app reads.
  await db.exec(`
    create schema neon_auth;
    create table neon_auth."user" (
      id uuid primary key, name text not null, email text not null,
      "emailVerified" boolean not null default true, "createdAt" timestamptz not null default now()
    );
  `);
  for (const [i, id] of users.entries()) {
    await db.query('insert into neon_auth."user" (id, name, email) values ($1, $2, $3)',
      [id, `Viewer${i}`, `viewer${i}@example.test`]);
  }
  await db.exec(await readFile('db/schema.sql', 'utf8'));
  for (const file of (await readdir('db/migrations')).sort()) {
    if (file.startsWith('0005_')) {
      await db.query(`
        insert into public.entries (user_id, movie_id, media_type, title, status)
        values ($1, 30, 'tv', 'Legacy manual watch', 'watched'),
               ($1, 31, 'tv', 'Legacy episode watch', 'watchlist')
      `, [viewer]);
      await db.query(`
        insert into public.tv_episodes_watched (user_id, show_id, season, episode) values ($1, 31, 1, 1)
      `, [viewer]);
    }
    await db.exec(await readFile(`db/migrations/${file}`, 'utf8'));
  }
}, 30_000);

afterAll(() => db.close());

it('deletes owned data and keeps pending identity removals blocked after cleanup', async () => {
  const removed = '00000000-0000-4000-8000-000000000010';
  const pending = '00000000-0000-4000-8000-000000000011';
  await db.query(`
    insert into neon_auth."user" (id, name, email)
    values ($1, 'Removal fixture', 'removed@example.test'),
           ($2, 'Pending fixture', 'pending@example.test')
  `, [removed, pending]);
  for (const id of [removed, pending]) {
    await saveEntry(id, { movieId: 33, title: 'Deletion fixture', status: 'watchlist' });
  }

  expect(await deleteAccount(removed)).toEqual({ authDeleted: true });
  expect(await getLibrary(removed)).toEqual([]);
  expect((await db.query('select id from neon_auth."user" where id = $1', [removed])).rows).toEqual([]);

  // Simulate a managed identity that cannot be deleted by the database role.
  await db.exec(`
    create function deny_pending_auth_removal() returns trigger language plpgsql as $$
    begin
      raise exception 'Identity deletion is unavailable';
    end;
    $$;
    create trigger deny_pending_auth_removal before delete on neon_auth."user"
    for each row when (old.id = '${pending}') execute function deny_pending_auth_removal();
  `);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(await deleteAccount(pending)).toEqual({ authDeleted: false });
  } finally {
    log.mockRestore();
  }
  expect(await getLibrary(pending)).toEqual([]);
  await db.query(`
    update public.account_deletions set deleted_at = now() - interval '2 years'
    where user_id in ($1, $2)
  `, [removed, pending]);
  await db.exec('select public.cleanup_operational_data()');
  expect((await db.query(`
    select user_id, auth_deleted from public.account_deletions where user_id in ($1, $2)
  `, [removed, pending])).rows).toEqual([{ user_id: pending, auth_deleted: false }]);
});

describe('P1 database integrity', () => {
  it('migrates existing whole-show decisions and repairs entries with episode history', async () => {
    expect(await getLibrary(viewer)).toEqual(expect.arrayContaining([
      expect.objectContaining({ movieId: 30, status: 'watched', tvManuallyWatched: true }),
      expect.objectContaining({ movieId: 31, status: 'watched', tvManuallyWatched: false }),
    ]));
  });

  it('applies partial settings without losing changes from another writer', async () => {
    await Promise.all([
      saveSettings(viewer, { profileVisibility: 'private' }),
      saveSettings(viewer, { showWatchTime: false }),
    ]);
    expect(await saveSettings(viewer, { emailNotifications: false })).toMatchObject({
      profileVisibility: 'private', showWatchTime: false, emailNotifications: false,
    });
  });

  it('applies review visibility to likes, notifications, tags and public aggregates', async () => {
    const review = await saveReview(author, {
      movieId: 20, title: 'Test film', rating: 9, body: 'Test review', taggedUserIds: [viewer],
    });
    expect(await getNotifications(viewer)).toEqual([expect.objectContaining({ tagStatus: 'pending' })]);
    expect(await setReviewLike(viewer, review.id, true)).toEqual({ liked: true, likeCount: 1 });
    expect(await setReviewLike(viewer, review.id, true)).toEqual({ liked: true, likeCount: 1 });
    expect(await setReviewLike(viewer, review.id, false)).toEqual({ liked: false, likeCount: 0 });
    expect(await setBlock(viewer, author, true)).toEqual({ blocked: true });
    expect(await setBlock(viewer, author, true)).toEqual({ blocked: true });
    expect(await getNotifications(viewer)).toEqual([]);
    expect(await respondToTag(viewer, review.id, 'accept')).toBeNull();
    expect(await setReviewLike(viewer, review.id, true)).toBeNull();
    expect(await setBlock(viewer, author, false)).toEqual({ blocked: false });
    await saveSettings(author, { profileVisibility: 'private' });
    expect(await getMovieReviews(20, viewer)).toEqual([]);
    expect(await getMovieStats(20)).toMatchObject({ reviewCount: 0, ratingCount: 0 });
    expect(await respondToTag(viewer, review.id, 'accept')).toBeNull();
    await saveSettings(author, { profileVisibility: 'public' });
    const responses = await Promise.all([
      respondToTag(viewer, review.id, 'accept'),
      respondToTag(viewer, review.id, 'decline'),
    ]);
    expect(responses.filter(Boolean)).toHaveLength(1);
    expect(await respondToTag(viewer, review.id, 'accept')).toEqual(responses[0]);
    expect((await getLibrary(viewer)).filter(({ movieId }) => movieId === 20)).toHaveLength(responses[0] ? 1 : 0);
    expect((await getMovieReviews(20, null))[0].tagged).toEqual([]);
    expect(await getMovieStats(20)).toMatchObject({ reviewCount: 1, ratingCount: 1, averageRating: 9 });
  });

  it('clears every notification and dismisses pending tag requests', async () => {
    const clearedUser = users[4];
    const review = await saveReview(author, {
      movieId: 22, title: 'Clear test', rating: 8, body: 'Clear this notification', taggedUserIds: [clearedUser],
    });
    expect(await getNotifications(clearedUser)).toHaveLength(1);
    await clearNotifications(clearedUser);
    expect(await getNotifications(clearedUser)).toEqual([]);
    expect(await respondToTag(clearedUser, review.id, 'accept')).toBeNull();
    expect(await getNotifications(clearedUser)).toEqual([]);
  });

  it('counts each public reviewer once per mood and leaves private reviews out of movie features', async () => {
    const privateReviewer = users[2];
    await saveSettings(privateReviewer, { profileVisibility: 'private' });
    await db.query(`
      insert into public.reviews (user_id, movie_id, title, rating, body, vibes, genre_ratings)
      values ($1, 101, 'Test film', 9, 'Public review', '{Tense,Tense,Dark}', '{"Thriller": 9}'),
             ($2, 101, 'Test film', 9, 'Another public review', '{Dark}', '{"Thriller": 7}'),
             ($3, 101, 'Test film', 10, 'Private review', '{Cozy}', '{"Thriller": 10}')
    `, [author, users[3], privateReviewer]);
    const features = await getCommunityFeatures([101]);
    expect(features.moods.get(101)).toEqual({
      reviewerCount: 2, counts: new Map([['Dark', 2], ['Tense', 1]]),
    });
    expect(features.craft.get(101)?.get('thriller')).toEqual({ score: 8, count: 2 });
  });

  it('separates saved titles from exclusions and uses the latest explicit feedback', async () => {
    await saveEntry(viewer, { movieId: 102, title: 'Saved film', status: 'watchlist' });
    await db.query(`
      insert into public.recommendation_feedback (user_id, movie_id, action, created_at)
      values ($1, 102, 'less_like_this', '2026-11-01'),
             ($1, 102, 'more_like_this', '2026-11-02'),
             ($1, 103, 'already_watched', '2026-11-01'),
             ($1, 103, 'more_like_this', '2026-11-03'),
             ($1, 104, 'not_interested', '2026-11-02')
    `, [viewer]);
    expect(await getRecommendationExclusions(viewer, [102, 103, 104, 105])).toEqual({
      saved: new Set([102]), excluded: new Set([103, 104]),
    });
    const input = await getRecommendationInputs(viewer);
    expect(input.feedback).toEqual([
      expect.objectContaining({ movieId: 103, action: 'more_like_this' }),
      expect.objectContaining({ movieId: 104, action: 'not_interested' }),
      expect.objectContaining({ movieId: 102, action: 'more_like_this' }),
    ]);
    expect(input.signals.some((signal) => signal.movie_id === 102)).toBe(false);
  });

  it('deduplicates reports and records the auto-hide with the state change', async () => {
    const review = await saveReview(author, { movieId: 21, title: 'Another film', rating: 5, body: 'Review' });
    const inputs = users.slice(1).map((reporterId) => ({ reporterId, reviewId: review.id, reason: 'other' as const }));
    await Promise.all([...inputs, inputs[0]].map(reportContent));
    expect((await db.query('select report_count, status from public.reviews where id = $1', [review.id])).rows)
      .toEqual([{ report_count: 5, status: 'hidden' }]);
    expect((await db.query('select action from public.review_moderation_actions where review_id = $1', [review.id])).rows)
      .toEqual([{ action: 'auto_hide' }]);
    expect(await setReviewLike(viewer, review.id, true)).toBeNull();
  });

  it('keeps manual TV status and episode history independent and exports both', async () => {
    await saveSettings(author, { profileVisibility: 'public' });
    const show = { id: 41, title: 'Test series', posterPath: null, releaseDate: null };
    const episodes = [{ number: 1, title: 'Pilot', runtime: 45, airDate: '2025-01-01' }];
    await saveTvProgress(author, show, null, 1, episodes);
    await saveEntry(author, { movieId: show.id, mediaType: 'tv', title: show.title, status: 'watched', favorite: true });
    expect(await getLibrary(author)).toContainEqual(expect.objectContaining({
      movieId: show.id, status: 'watched', tvManuallyWatched: false, favorite: true,
    }));
    await saveEntry(author, { movieId: show.id, mediaType: 'tv', title: show.title, status: 'watched' });
    await removeTvEpisodes(author, show.id, 1);
    expect(await getLibrary(author)).toContainEqual(expect.objectContaining({
      movieId: show.id, status: 'watched', tvManuallyWatched: true,
    }));
    await saveTvProgress(author, show, null, 1, episodes);
    await saveEntry(author, { movieId: show.id, mediaType: 'tv', title: show.title, status: 'watchlist' });
    expect(await exportAccount(author)).toMatchObject({
      schemaVersion: 2,
      account: { email: 'viewer0@example.test' },
      settings: { profile_visibility: 'public' },
      episodes: [{ show_id: show.id, season: 1, episode: 1 }],
      entries: expect.arrayContaining([expect.objectContaining({
        movie_id: show.id, status: 'watched', tv_manually_watched: false,
      })]),
      likes: [], blocks: [], starterFilms: [],
    });
    await removeTvEpisodes(author, show.id, 1);
    expect(await getLibrary(author)).toContainEqual(expect.objectContaining({
      movieId: show.id, status: 'watchlist', watchedAt: null,
    }));
    await saveTvProgress(author, show, null, 1, episodes);
    await deleteEntry(author, show.id, 'tv');
    expect((await exportAccount(author)).episodes).toEqual([]);
  });

  it('removes library entries and their matching reminders atomically', async () => {
    const id = 99123;
    await saveEntry(author, { movieId: id, title: 'Atomic movie', status: 'watchlist' });
    await saveEntry(author, { movieId: id, mediaType: 'tv', title: 'Atomic TV', status: 'watchlist' });
    await db.query(`
      insert into public.release_reminders (user_id, movie_id, media_type, title, release_date, lead_days)
      values ($1, $2, 'movie', 'Atomic movie', current_date + 10, 1),
             ($1, $2, 'tv', 'Atomic TV', current_date + 10, 1)
    `, [author, id]);
    await db.exec(`
      create function fail_reminder_delete_test() returns trigger language plpgsql as $$
      begin
        raise exception 'test reminder deletion failed';
      end;
      $$;
      create trigger fail_reminder_delete_test before delete on public.release_reminders
      for each row when (old.movie_id = 99123) execute function fail_reminder_delete_test();
    `);
    try {
      await expect(deleteEntry(author, id, 'movie')).rejects.toThrow('test reminder deletion failed');
      expect(await getLibrary(author)).toContainEqual(expect.objectContaining({ movieId: id, mediaType: 'movie' }));
      await expect(deleteEntry(author, id, 'tv')).rejects.toThrow('test reminder deletion failed');
      expect(await getLibrary(author)).toContainEqual(expect.objectContaining({ movieId: id, mediaType: 'tv' }));
    } finally {
      await db.exec('drop trigger fail_reminder_delete_test on public.release_reminders; drop function fail_reminder_delete_test();');
    }
    await deleteEntry(author, id, 'movie');
    expect((await db.query('select media_type from public.release_reminders where user_id = $1 and movie_id = $2', [author, id])).rows)
      .toEqual([{ media_type: 'tv' }]);
    await deleteEntry(author, id, 'tv');
    expect((await db.query('select media_type from public.release_reminders where user_id = $1 and movie_id = $2', [author, id])).rows)
      .toEqual([]);
  });

  it('materializes due release reminders once and respects notification settings', async () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await db.query(`
      insert into public.release_reminders (user_id, movie_id, media_type, title, release_date, lead_days)
      values ($1, 90, 'movie', 'Due film', $2::date, 3)
    `, [author, tomorrow]);
    await materializeReleaseReminders(author);
    await materializeReleaseReminders(author);
    expect(await getNotifications(author)).toEqual([expect.objectContaining({
      type: 'release_reminder', title: 'Due film',
    })]);
    await saveSettings(author, { releaseReminders: false });
    expect(await getNotifications(author)).toEqual([]);
    expect((await exportAccount(author)).reminders).toEqual([expect.objectContaining({
      movie_id: 90, lead_days: 3,
    })]);
  });
});
