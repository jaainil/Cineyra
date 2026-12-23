/// <reference types="node" />
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { deleteAccount, exportAccount } from '@/server/account';
import {
  clearNotifications, deleteEntry, deleteReview, getLibrary, getMyProfile, getProfileByUsername, getMovieReviews, getMovieStats, getNotifications,
  respondToTag, saveEntry, saveReview, searchProfiles, setReviewLike,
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

async function createFixtureUser(id: string, name: string) {
  await db.query(
    'insert into neon_auth."user" (id, name, email) values ($1, $2, $3) on conflict (id) do nothing',
    [id, name, `${id.slice(-6)}@example.test`]
  );
}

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
    expect((await getMovieStats(20)).ratingDistribution).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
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
    expect(await getMovieStats(20)).toMatchObject({
      reviewCount: 1,
      ratingCount: 1,
      averageRating: 9,
      ratingDistribution: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
    });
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

  it('does not resend a release reminder after the inbox is cleared', async () => {
    const reminderUser = '00000000-0000-4000-8000-000000000201';
    await createFixtureUser(reminderUser, 'Reminder clear');
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await db.query(`
      insert into public.release_reminders (user_id, movie_id, media_type, title, release_date, lead_days)
      values ($1, 201, 'movie', 'Clear test film', $2::date, 3)
    `, [reminderUser, tomorrow]);

    await materializeReleaseReminders(reminderUser);
    expect(await getNotifications(reminderUser)).toEqual([expect.objectContaining({
      type: 'release_reminder', title: 'Clear test film',
    })]);
    expect((await db.query(`
      select notified_release_date::text as date, notified_lead_days as lead
      from public.release_reminders where user_id = $1 and movie_id = 201
    `, [reminderUser])).rows).toEqual([{ date: tomorrow, lead: 3 }]);

    await clearNotifications(reminderUser);
    expect(await getNotifications(reminderUser)).toEqual([]);
    await materializeReleaseReminders(reminderUser);
    expect(await getNotifications(reminderUser)).toEqual([]);
  });

  it('notifies again when a reminder moves to a new release date', async () => {
    const reminderUser = '00000000-0000-4000-8000-000000000202';
    await createFixtureUser(reminderUser, 'Reminder refire');
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const dayAfter = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await db.query(`
      insert into public.release_reminders (user_id, movie_id, media_type, title, release_date, lead_days)
      values ($1, 202, 'movie', 'Refire test film', $2::date, 3)
    `, [reminderUser, tomorrow]);

    await materializeReleaseReminders(reminderUser);
    expect(await getNotifications(reminderUser)).toHaveLength(1);

    await db.query(`
      update public.release_reminders set release_date = $2::date
      where user_id = $1 and movie_id = 202
    `, [reminderUser, dayAfter]);
    await materializeReleaseReminders(reminderUser);
    const notifications = await getNotifications(reminderUser);
    expect(notifications).toHaveLength(2);
    expect(new Set(notifications.map((item) => item.body)).size).toBe(2);
  });

  it('notifies scheduler reminders even when the user has no settings row', async () => {
    const reminderUser = '00000000-0000-4000-8000-000000000203';
    await createFixtureUser(reminderUser, 'Scheduler default');
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await db.query(`
      insert into public.release_reminders (user_id, movie_id, media_type, title, release_date, lead_days)
      values ($1, 203, 'movie', 'Scheduler film', $2::date, 3)
    `, [reminderUser, tomorrow]);
    expect((await db.query('select 1 from public.user_settings where user_id = $1', [reminderUser])).rows)
      .toEqual([]);

    const script = await readFile('scripts/send-release-reminders.mjs', 'utf8');
    const match = script.match(/const rows = await sql`([\s\S]*?)`;/);
    expect(match).not.toBeNull();
    await db.query(match![1]);

    expect((await db.query(`
      select title from public.notifications
      where user_id = $1 and type = 'release_reminder'
    `, [reminderUser])).rows).toEqual([{ title: 'Scheduler film' }]);
    expect((await db.query(`
      select notified_release_date::text as date, notified_lead_days as lead
      from public.release_reminders where user_id = $1 and movie_id = 203
    `, [reminderUser])).rows).toEqual([{ date: tomorrow, lead: 3 }]);

    await db.query(match![1]);
    expect((await db.query(`
      select count(*)::int as count from public.notifications
      where user_id = $1 and type = 'release_reminder'
    `, [reminderUser])).rows).toEqual([{ count: 1 }]);
  });

  it('searches underscore usernames and treats LIKE wildcards literally', async () => {
    const searchUser = '00000000-0000-4000-8000-000000000204';
    await createFixtureUser(searchUser, 'Search fixture');
    await db.query(`
      insert into public.profiles (id, username, display_name)
      values ($1, 'jainil_p', 'Jainil P')
    `, [searchUser]);

    expect((await searchProfiles('jainil_p', null)).map((profile) => profile.username))
      .toContain('jainil_p');
    expect(await searchProfiles('jainil_%', null)).toEqual([]);
    expect(await searchProfiles('__', null)).toEqual([]);
    expect(await searchProfiles('%%', null)).toEqual([]);
  });

  it('stores the review watch date and returns it only to its author', async () => {
    const reviewUser = '00000000-0000-4000-8000-000000000207';
    await createFixtureUser(reviewUser, 'Dated reviewer');
    const watchedAt = '2024-05-06T12:00:00.000Z';
    const created = await saveReview(reviewUser, {
      movieId: 303,
      title: 'Dated film',
      rating: 8,
      body: 'Watched on a rainy afternoon.',
      watchedAt,
    });
    expect(created.watchedAt).toBe(watchedAt);
    const entry = (await db.query(`
      select watched_at from public.entries where user_id = $1 and movie_id = 303
    `, [reviewUser])).rows[0] as { watched_at: Date | string };
    expect(new Date(entry.watched_at).toISOString()).toBe(watchedAt);

    expect((await getMovieReviews(303, reviewUser))[0]?.watchedAt).toBe(watchedAt);
    expect((await getMovieReviews(303, viewer))[0]?.watchedAt).toBeNull();

    const nextWatchedAt = '2024-05-07T12:00:00.000Z';
    const updated = await saveReview(reviewUser, {
      movieId: 303,
      title: 'Dated film',
      rating: 9,
      body: 'Rewatched on a rainy afternoon.',
      watchedAt: nextWatchedAt,
    });
    expect(updated.watchedAt).toBe(nextWatchedAt);

    // Editing a review without touching the date keeps the stored date.
    const preserved = await saveReview(reviewUser, {
      movieId: 303,
      title: 'Dated film',
      rating: 9,
      body: 'Still great on a rainy afternoon.',
    });
    expect(preserved.watchedAt).toBe(nextWatchedAt);
  });

  it('keeps library details out of the profile other people see', async () => {
    const owner = '00000000-0000-4000-8000-000000000208';
    await createFixtureUser(owner, 'Private details');
    await saveEntry(owner, {
      movieId: 305, title: 'Loved film', status: 'watched', favorite: true, rating: 9,
    });
    await db.query(`
      insert into public.user_preferences (user_id, country, moods) values ($1, 'CA', '{tense}')
      on conflict (user_id) do update set country = 'CA'
    `, [owner]);

    const own = await getMyProfile(owner, owner);
    expect(own?.favorites[0]).toMatchObject({ rating: 9, status: 'watched' });
    expect(own?.stats).toHaveProperty('watchlist');
    expect(own?.taste).toMatchObject({ country: 'CA' });

    for (const reader of [null, viewer]) {
      const seen = await getProfileByUsername(own!.username, reader);
      expect(seen?.favorites).toEqual([
        { movieId: 305, mediaType: 'movie', title: 'Loved film', posterPath: null, releaseDate: null },
      ]);
      expect(Object.keys(seen!.stats).sort()).toEqual(['favorites', 'reviews', 'watchMinutes', 'watched']);
      expect(Object.keys(seen!.taste!).sort()).toEqual(['directors', 'genres', 'industries']);
    }
  });

  it('does not let an author clear moderation by deleting the review', async () => {
    const writer = '00000000-0000-4000-8000-000000000209';
    await createFixtureUser(writer, 'Moderated writer');
    const input = { movieId: 306, title: 'Reported film', rating: 2, body: 'A reported review.' };
    const { id } = await saveReview(writer, input);
    await db.query('insert into public.reports (reporter_id, review_id, reason) values ($1, $2, $3)', [viewer, id, 'spam']);

    for (const status of ['hidden', 'removed']) {
      await db.query('update public.reviews set status = $2 where id = $1', [id, status]);
      expect(await deleteReview(writer, id)).toBe('moderated');
      await saveReview(writer, input);
      expect((await db.query('select status from public.reviews where id = $1', [id])).rows).toEqual([{ status }]);
    }
    expect((await db.query('select 1 from public.reports where review_id = $1', [id])).rows).toHaveLength(1);

    await db.query(`update public.reviews set status = 'published' where id = $1`, [id]);
    expect(await deleteReview(viewer, id)).toBe('missing');
    expect(await deleteReview(writer, id)).toBe('deleted');
    expect(await deleteReview(writer, id)).toBe('missing');
  });

  it('includes the viewer’s old review when newer public reviews fill the page', async () => {
    await saveReview(viewer, {
      movieId: 304, title: 'Popular film', rating: 8, body: 'The viewer’s original review.',
    });
    await db.query(`update public.reviews set created_at = '2000-01-01' where movie_id = 304`);
    await db.exec(`
      insert into neon_auth."user" (id, name, email)
      select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
             'Reviewer ' || n, n || '@example.test'
      from generate_series(1001, 1050) n;

      insert into public.profiles (id, username, display_name)
      select id, 'paged_' || right(id::text, 4), name
      from neon_auth."user" where name like 'Reviewer %';

      insert into public.reviews (user_id, movie_id, title, rating, body)
      select id, 304, 'Popular film', 9, 'A newer review.'
      from public.profiles where username like 'paged_%';
    `);

    expect((await getMovieReviews(304, viewer)).find(({ isMine }) => isMine)?.body)
      .toBe('The viewer’s original review.');
    expect((await getMovieReviews(304, null)).some(({ author }) => author.id === viewer)).toBe(false);
  });

  it('preserves stored posters and release dates when later saves omit them', async () => {
    const metadataUser = '00000000-0000-4000-8000-000000000205';
    await createFixtureUser(metadataUser, 'Metadata fixture');

    const savedEntry = await saveEntry(metadataUser, {
      movieId: 301,
      title: 'Art film',
      posterPath: '/art.jpg',
      releaseDate: '2024-02-03',
      status: 'watchlist',
    });
    expect(savedEntry).toMatchObject({ posterPath: '/art.jpg', releaseDate: '2024-02-03' });
    const updatedEntry = await saveEntry(metadataUser, {
      movieId: 301,
      title: 'Art film',
      posterPath: null,
      releaseDate: null,
      status: 'watched',
    });
    expect(updatedEntry).toMatchObject({ posterPath: '/art.jpg', releaseDate: '2024-02-03' });

    const savedReview = await saveReview(metadataUser, {
      movieId: 302,
      title: 'Review film',
      posterPath: '/review.jpg',
      releaseDate: '2024-03-04',
      rating: 8,
      body: 'Good film',
    });
    expect(savedReview).toMatchObject({ posterPath: '/review.jpg', releaseDate: '2024-03-04' });
    const updatedReview = await saveReview(metadataUser, {
      movieId: 302,
      title: 'Review film',
      posterPath: null,
      releaseDate: null,
      rating: 9,
      body: 'Better film',
    });
    expect(updatedReview).toMatchObject({ posterPath: '/review.jpg', releaseDate: '2024-03-04' });
  });

  it('backfills reminder delivery markers for notifications that already exist', async () => {
    const reminderUser = '00000000-0000-4000-8000-000000000206';
    await createFixtureUser(reminderUser, 'Reminder backfill');
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await db.query(`
      insert into public.release_reminders (user_id, movie_id, media_type, title, release_date, lead_days)
      values ($1, 204, 'movie', 'Backfill film', $2::date, 3)
    `, [reminderUser, tomorrow]);
    await db.query(`
      insert into public.notifications (user_id, type, movie_id, media_type, title, body)
      values ($1, 'release_reminder', 204, 'movie', 'Backfill film', 'Already sent')
    `, [reminderUser]);

    await db.exec(await readFile('db/migrations/0011_release_reminder_notified.sql', 'utf8'));
    expect((await db.query(`
      select notified_release_date::text as date, notified_lead_days as lead
      from public.release_reminders where user_id = $1 and movie_id = 204
    `, [reminderUser])).rows).toEqual([{ date: tomorrow, lead: 3 }]);
  });
});
