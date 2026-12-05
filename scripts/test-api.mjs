#!/usr/bin/env node
/**
 * End-to-end API test against a running Cineyra server.
 *
 * 1. Creates a real Neon Auth user.
 * 2. Reads a JWT from the session.
 * 3. Exercises profile, library and public review endpoints with Bearer auth.
 *
 * Usage:
 *   npx expo serve --port 8099
 *   npm run test:api
 */
import { randomUUID } from 'node:crypto';

import { createAuthClient } from '@neon/auth';
import { BetterAuthVanillaAdapter } from '@neon/auth/vanilla/adapters';
import { assertTestTarget } from './test-target.mjs';

const API = process.env.TEST_API_ORIGIN ?? 'http://localhost:8099';
const authURL = process.env.NEON_AUTH_BASE_URL;
if (!authURL) {
  console.error('NEON_AUTH_BASE_URL is missing. Run `neon deploy` first.');
  process.exit(1);
}
assertTestTarget({ authUrl: authURL, apiUrl: API });

let cookie = '';
const auth = createAuthClient(authURL, {
  adapter: BetterAuthVanillaAdapter({
    fetchOptions: {
      headers: { origin: process.env.EXPO_PUBLIC_APP_ORIGIN ?? 'http://localhost:8081' },
      onSuccess: (ctx) => {
        const setCookies = ctx.response.headers.getSetCookie?.() ?? [];
        const raw = setCookies[0] ?? ctx.response.headers.get('set-cookie') ?? '';
        if (/session_token=/.test(raw)) cookie = raw.split(';')[0];
      },
    },
  }),
});

const stamp = Date.now();
const email = `cinephile.api.${stamp}@example.com`;
const password = `Test-${randomUUID()}-Aa1!`;

const signup = await auth.signUp.email({
  email,
  password,
  name: 'API Smoke Test',
});
if (signup.error) {
  console.error('Sign-up failed:', signup.error.message);
  process.exit(1);
}

const session = await auth.getSession({ fetchOptions: { headers: { cookie } } });
const jwt = session.data?.session?.token;
if (!jwt) {
  console.error('No JWT returned by the session.');
  process.exit(1);
}

async function call(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${jwt}`,
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`${options.method ?? 'GET'} ${path} -> ${response.status}: ${body?.error}`);
  }
  return body;
}

const results = {};

const profile = await call('/api/profile');
results.profile = { username: profile.profile.username, stats: profile.profile.stats };

await call('/api/library', {
  method: 'POST',
  body: {
    movieId: 693134,
    title: 'Dune: Part Two',
    posterPath: '/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    releaseDate: '2024-02-27',
    status: 'watchlist',
  },
});

await call('/api/library', {
  method: 'POST',
  body: {
    movieId: 693134,
    title: 'Dune: Part Two',
    posterPath: '/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    releaseDate: '2024-02-27',
    status: 'watched',
    rating: 9,
    favorite: true,
  },
});

const library = await call('/api/library');
results.library = library.entries.map((entry) => ({
  title: entry.title,
  status: entry.status,
  rating: entry.rating,
  favorite: entry.favorite,
}));

const reviewResponse = await call('/api/reviews', {
  method: 'POST',
  body: {
    movieId: 693134,
    title: 'Dune: Part Two',
    posterPath: '/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    releaseDate: '2024-02-27',
    rating: 9,
    body: 'Villeneuve turns sand into opera. The sound design alone is worth the ticket.',
    genreRatings: { 'Science Fiction': 10, Adventure: 9, Action: 8 },
  },
});
results.review = {
  id: reviewResponse.review.id,
  rating: reviewResponse.review.rating,
  genreRatings: reviewResponse.review.genreRatings,
  author: reviewResponse.review.author.username,
};

const movieReviews = await call('/api/reviews?movieId=693134');
results.movieReviewCount = movieReviews.reviews.length;

const like = await call('/api/reviews/like', {
  method: 'POST',
  body: { reviewId: reviewResponse.review.id },
});
const unlike = await call('/api/reviews/like', {
  method: 'POST',
  body: { reviewId: reviewResponse.review.id },
});
results.likeToggle = { liked: like.liked, likedCount: like.likeCount, unliked: unlike.liked };

const publicProfile = await call(`/api/users/${profile.profile.username}`);
results.publicProfile = {
  username: publicProfile.profile.username,
  watched: publicProfile.profile.stats.watched,
  reviews: publicProfile.profile.reviews.length,
  favorites: publicProfile.profile.favorites.length,
};

const movieDetail = await call('/api/movies/693134');
results.community = movieDetail.community;

const interest = await call('/api/movies/interest?window=year');
results.interest = { window: interest.window, count: interest.movies.length, source: interest.source };

const calendar = await call('/api/movies/calendar?from=2026-12-01&to=2026-12-31');
results.calendar = { count: calendar.items.length, source: calendar.source };

const collections = await call('/api/collections');
results.collections = collections.collections.length;

console.log(JSON.stringify({ ok: true, user: email, ...results }, null, 2));
