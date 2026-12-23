#!/usr/bin/env node
/**
 * P0 end-to-end smoke test: moderation, consent, settings, export, deletion.
 * Requires a running server: `npx expo serve --port 8099`.
 */
import { randomUUID } from 'node:crypto';

import { neon } from '@neondatabase/serverless';
import { assertTestTarget } from './test-target.mjs';

const API = process.env.TEST_API_ORIGIN ?? 'http://localhost:8099';
const authURL = process.env.NEON_AUTH_BASE_URL;
const origin = process.env.EXPO_PUBLIC_APP_ORIGIN ?? 'http://localhost:8081';
if (!authURL) {
  console.error('NEON_AUTH_BASE_URL is missing. Run `neon deploy` first.');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is missing. Set it in .env.test.local for the disposable branch.');
  process.exit(1);
}
assertTestTarget({ authUrl: authURL, apiUrl: API, databaseUrl: process.env.DATABASE_URL });
const sql = neon(process.env.DATABASE_URL);

let failures = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`ok   ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
}

async function authPost(path, body) {
  const response = await fetch(`${authURL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`${path} -> ${response.status}: ${data?.message ?? data?.error}`);
  }
  return { response, data };
}

async function signUp(name) {
  const stamp = Date.now() + Math.floor(Math.random() * 1000);
  const email = `cinephile.p0.${stamp}.${name}@example.com`;
  const password = `Test-${randomUUID()}-Aa1!`;

  await authPost('/sign-up/email', { email, password, name: `P0 ${name}` });
  // This branch requires verification; tests mark the address directly.
  await sql`update neon_auth."user" set "emailVerified" = true where email = ${email}`;

  const { response, data } = await authPost('/sign-in/email', { email, password });
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0];

  const tokenResponse = await fetch(`${authURL}/token`, {
    headers: { cookie, origin },
  });
  const tokenBody = await tokenResponse.json().catch(() => null);
  const token = tokenBody?.token;
  if (!token) throw new Error('No JWT returned by the token endpoint');
  return { email, password, token, id: data.user?.id };
}

async function call(token, path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

async function must(token, path, options) {
  const result = await call(token, path, options);
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`${options?.method ?? 'GET'} ${path} -> ${result.status}: ${result.body?.error}`);
  }
  return result.body;
}

const a = { name: 'a' };
const b = { name: 'b' };

try {
  const userA = await signUp(a.name);
  const userB = await signUp(b.name);

  const profileA = await must(userA.token, '/api/profile');
  const profileB = await must(userB.token, '/api/profile');
  check('profile created', !!profileA.profile?.id && !!profileB.profile?.id);

  const defaults = await must(userA.token, '/api/settings');
  check('settings defaults', defaults.settings.profileVisibility === 'public');

  const saved = await must(userA.token, '/api/settings', {
    method: 'PATCH',
    body: { profileVisibility: 'private', allowTagging: true, showWatchTime: false },
  });
  check('settings update', saved.settings.profileVisibility === 'private' && saved.settings.showWatchTime === false);

  const privateProfile = await call(userB.token, `/api/users/${profileA.profile.username}`);
  check('private profile hidden from others', privateProfile.status === 404, `status ${privateProfile.status}`);

  const review = await must(userB.token, '/api/reviews', {
    method: 'POST',
    body: {
      movieId: 693134,
      title: 'Dune: Part Two',
      posterPath: '/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
      releaseDate: '2024-02-27',
      rating: 9,
      body: 'Sand, sound and scale. A theatrical argument for the big screen.',
      taggedUserIds: [profileA.profile.id],
    },
  });
  check('review with tag', !!review.review?.id);

  const authorLibrary = await must(userB.token, '/api/library');
  check(
    'review syncs watched entry and rating',
    authorLibrary.entries.some(
      (entry) => entry.movieId === 693134 && entry.status === 'watched' && entry.rating === 9
    )
  );

  const liked = await must(userA.token, '/api/reviews/like', {
    method: 'POST',
    body: { reviewId: review.review.id, liked: true },
  });
  check('like set with current count', liked.liked === true && liked.likeCount === 1);
  const unliked = await must(userA.token, '/api/reviews/like', {
    method: 'POST',
    body: { reviewId: review.review.id, liked: false },
  });
  check('like cleared with current count', unliked.liked === false && unliked.likeCount === 0);

  const notifications = await must(userA.token, '/api/notifications');
  const tagNotification = notifications.notifications.find(
    (item) => item.type === 'review_tag' && item.reviewId === review.review.id
  );
  check('tag notification pending', tagNotification?.tagStatus === 'pending', JSON.stringify(tagNotification?.tagStatus));

  const accepted = await must(userA.token, '/api/tags', {
    method: 'POST',
    body: { reviewId: review.review.id, action: 'accept' },
  });
  check('tag accepted', accepted.accepted === true);

  const library = await must(userA.token, '/api/library');
  check(
    'accepted tag adds watchlist',
    library.entries.some((entry) => entry.movieId === 693134 && entry.status === 'watchlist')
  );

  const blocked = await must(userA.token, '/api/blocks', {
    method: 'POST',
    body: { userId: profileB.profile.id, blocked: true },
  });
  check('block toggled on', blocked.blocked === true);

  const movieReviews = await must(userA.token, '/api/reviews?movieId=693134');
  check(
    'blocked author hidden',
    !movieReviews.reviews.some((item) => item.author.id === profileB.profile.id)
  );

  const report = await call(userA.token, '/api/reports', {
    method: 'POST',
    body: { reviewId: review.review.id, targetUserId: profileB.profile.id, reason: 'other' },
  });
  check('blocked review is not reportable', report.status === 404, `status ${report.status}`);

  const unblocked = await must(userA.token, '/api/blocks', {
    method: 'POST',
    body: { userId: profileB.profile.id, blocked: false },
  });
  check('block toggled off', unblocked.blocked === false);
  const visibleReport = await call(userA.token, '/api/reports', {
    method: 'POST',
    body: { reviewId: review.review.id, reason: 'other' },
  });
  check('visible review can be reported', visibleReport.status === 201);

  const exported = await must(userA.token, '/api/account/export', {
    method: 'POST',
    body: { password: userA.password },
  });
  check('versioned data export', exported.schemaVersion === 2 && exported.settings?.profile_visibility === 'private' &&
    Array.isArray(exported.episodes) && Array.isArray(exported.likes) && Array.isArray(exported.blocks) &&
    Array.isArray(exported.reminders));

  // TV progress must promote the show to watched and delete episode progress
  // together with the show.
  await must(userA.token, '/api/tv/progress', {
    method: 'POST',
    body: { id: 1399, season: 1, watched: true, watchedOn: '2024-01-01' },
  });
  const afterSeason = await must(userA.token, '/api/tv/progress');
  check(
    'TV season adds episodes',
    afterSeason.episodes.some((episode) => episode.showId === 1399)
  );
  const tvLibrary = await must(userA.token, '/api/library');
  check(
    'TV show promoted to watched',
    tvLibrary.entries.some(
      (entry) => entry.movieId === 1399 && entry.mediaType === 'tv' && entry.status === 'watched'
    )
  );
  await must(userA.token, '/api/tv/progress', {
    method: 'POST',
    body: { id: 1399, watched: false },
  });
  const afterTvDelete = await must(userA.token, '/api/tv/progress');
  check(
    'TV show delete removes episodes',
    !afterTvDelete.shows.some((show) => show.id === 1399) &&
      !afterTvDelete.episodes.some((episode) => episode.showId === 1399)
  );

  const backfill = await must(userA.token, '/api/account/backfill', { method: 'POST' });
  check('runtime backfill', typeof backfill.minutes === 'number');

  const wrongPassword = await call(userA.token, '/api/account', {
    method: 'DELETE',
    body: { password: 'not-the-password' },
  });
  check('deletion needs the right password', wrongPassword.status === 403, `status ${wrongPassword.status}`);
  const deleted = await must(userA.token, '/api/account', {
    method: 'DELETE',
    body: { password: userA.password },
  });
  check('account deleted', deleted.ok === true);

  const afterDelete = await call(userA.token, '/api/profile');
  check('deleted profile unavailable', afterDelete.status === 404 || afterDelete.status === 401, `status ${afterDelete.status}`);

  await must(userB.token, '/api/account', { method: 'DELETE', body: { password: userB.password } });
  console.log(failures ? `\n${failures} check(s) failed.` : '\nAll P0 checks passed.');
  process.exit(failures ? 1 : 0);
} catch (error) {
  console.error('\nP0 test aborted:', error.message);
  process.exit(1);
}
