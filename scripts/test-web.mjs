import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const socket = createServer().listen(0, '127.0.0.1');
await once(socket, 'listening');
const { port } = socket.address();
await new Promise((resolve) => socket.close(resolve));
const origin = `http://127.0.0.1:${port}`;
await mkdir('.expo', { recursive: true });
const directory = await mkdtemp(resolve('.expo/cineyra-web-test-'));
const output = join(directory, 'dist');
const env = {
  ...process.env, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', CI: '1',
  EXPO_PUBLIC_APP_ORIGIN: origin, EXPO_PUBLIC_NEON_AUTH_URL: `${origin}/fixture-auth`,
  EXPO_PUBLIC_API_URL: origin, EXPO_PUBLIC_SENTRY_DSN: '',
};
for (const key of ['DATABASE_URL', 'NEON_AUTH_BASE_URL', 'NEON_AUTH_JWKS_URL', 'TMDB_API_KEY', 'OPENROUTER_API_KEY']) {
  delete env[key];
}
const expo = (...args) => spawn(process.execPath, ['node_modules/expo/bin/cli', ...args], { env, stdio: 'inherit' });

let server;
let browser;
try {
  const [exportCode] = await once(expo('export', '--platform', 'web', '--output-dir', output), 'exit');
  assert.equal(exportCode, 0, 'Expo web export');
  server = expo('serve', output, '--port', String(port));

  let health;
  for (let attempt = 0; !health && attempt < 40; attempt++) {
    if (server.exitCode !== null) throw new Error(`Expo serve exited with status ${server.exitCode}`);
    health = await fetch(`${origin}/api/health`).catch(() => null);
    if (!health) await delay(250);
  }
  assert.equal(health?.status, 503, 'Health without credentials');
  const home = await fetch(`${origin}/api/movies/home?country=CA`).then((response) => response.json());
  assert.equal(home.country, 'CA');
  assert.equal(home.source, 'offline');
  assert.deepEqual(home.upcoming, []);
  assert.equal(home.sections.nowPlaying.status, 'unavailable');
  const protectedRoute = await fetch(`${origin}/api/ai/review-coach`, { method: 'POST', body: '{}' });
  assert.equal(protectedRoute.status, 401, 'Export includes the protected AI handler');

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(`${page.url()}: ${error.message}`));
  const user = { id: '00000000-0000-4000-8000-000000000001', name: 'Fixture Viewer', email: 'viewer@example.test', emailVerified: true };
  const other = { id: '00000000-0000-4000-8000-000000000002', username: 'fixtureauthor', displayName: 'Fixture Author' };
  const time = new Date().toISOString();
  const entry = { id: 1, movieId: 122, mediaType: 'movie', title: 'Fixture film', status: 'watchlist', rating: null, updatedAt: time };
  const review = {
    id: 1, movieId: 122, mediaType: 'movie', title: 'Fixture film', rating: 8, body: 'Fixture review',
    genreRatings: {}, author: other, likeCount: 0, likedByMe: false, isMine: false, createdAt: time, updatedAt: time,
  };
  const profile = {
    ...user, username: 'fixtureviewer', displayName: user.name, favorites: [], reviews: [],
    stats: { watched: 0, watchlist: 0, reviews: 0, favorites: 0, watchMinutes: 0 },
    taste: { country: 'CA', genres: [], directors: [], moods: [], languages: [], industries: [], onboardingCompleted: true },
  };
  const settings = { profileVisibility: 'public', allowTagging: true, showWatchTime: true, emailNotifications: true, taggingNotifications: true, releaseReminders: true };
  let signedIn = false;
  let signOutOffline = false;
  let accepted = false;
  let notificationsCleared = false;
  let reports = 0;
  await page.route('**/fixture-auth/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/sign-in/email')) {
      assert.equal(route.request().postDataJSON().email, user.email);
      signedIn = true;
      return route.fulfill({ json: { token: 'fixture-session', user } });
    }
    if (path.endsWith('/sign-out')) {
      if (signOutOffline) return route.abort();
      signedIn = false;
      return route.fulfill({ json: { success: true } });
    }
    return route.fulfill({
      json: signedIn ? { user, session: { id: 'fixture', token: 'fixture-jwt', userId: user.id, expiresAt: time } } : null,
    });
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/movies/home') return route.continue();
    if (path === '/api/reviews') return route.fulfill({ json: { reviews: [review] } });
    if (!signedIn) return route.fulfill({ status: 401, json: { error: 'Sign in to continue' } });
    const notifications = [{
      id: 1, type: 'review_tag', reviewId: 1, movieId: 122, mediaType: 'movie',
      title: 'Fixture invitation', actor: other, tagStatus: accepted ? 'accepted' : 'pending', createdAt: time,
    }, {
      id: 2, type: 'release_reminder', reviewId: null, movieId: 123, mediaType: 'movie',
      title: 'Fixture release', body: 'Fixture release releases on 20 Dec 2026.',
      releaseDate: '2026-12-20', actor: null, tagStatus: null, createdAt: time,
    }];
    if (path === '/api/tags') {
      assert.equal(route.request().postDataJSON().action, 'accept');
      accepted = true;
      return route.fulfill({ json: { accepted: true } });
    }
    if (path === '/api/account/export') {
      assert.equal(route.request().method(), 'POST');
      if (route.request().postDataJSON().password !== 'FixturePassword123!') {
        return route.fulfill({ status: 403, json: { error: 'That password is incorrect.' } });
      }
    }
    if (path === '/api/reports') {
      reports++;
      return route.fulfill({ status: 201, json: { ok: true } });
    }
    if (path === '/api/notifications') {
      if (route.request().method() === 'DELETE') {
        notificationsCleared = true;
        return route.fulfill({ json: { ok: true } });
      }
      if (route.request().method() !== 'GET') return route.fulfill({ json: { ok: true } });
      return route.fulfill({
        json: {
          notifications: notificationsCleared ? [] : notifications,
          count: notificationsCleared ? 0 : accepted ? 0 : 1,
        },
      });
    }
    const fixtures = {
      '/api/account/backfill': { filled: 0 },
      '/api/account/export': { schemaVersion: 1, account: { email: user.email }, entries: accepted ? [entry] : [] },
      '/api/blocks': { users: [] },
      '/api/library': { entries: accepted ? [entry] : [] },
      '/api/notifications': { notifications, count: accepted ? 0 : 1 },
      '/api/profile': { profile },
      '/api/recommendations': { personalized: false, hero: null, rails: [], taste: profile.taste },
      '/api/reminders': { reminders: [] },
      '/api/settings': { settings },
    };
    return route.fulfill({ json: fixtures[path] ?? {} });
  });
  // Keep bundled and synthetic requests local.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());

  await page.goto(`${origin}/`);
  await page.getByText('Release information is temporarily unavailable.').first().waitFor();
  await page.goto(`${origin}/sign-in?mode=signin`);
  await page.getByRole('textbox', { name: 'Email or username' }).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('FixturePassword123!');
  await page.getByRole('button', { name: 'Show password' }).click();
  await page.getByRole('button', { name: 'Hide password' }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((url) => url.pathname !== '/sign-in');
  assert.equal(signedIn, true);

  await page.goto(`${origin}/notifications`);
  await page.getByText('Fixture release', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Save to watchlist' }).click();
  await page.getByRole('button', { name: 'Save to watchlist' }).waitFor({ state: 'hidden' });
  assert.equal(accepted, true);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Clear all notifications' }).click();
  await page.getByText('Nothing yet', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Clear all notifications' }).waitFor({ state: 'hidden' });
  await page.goto(`${origin}/library`);
  await page.getByText('Fixture film', { exact: true }).waitFor();

  assert.equal(await page.getByText('Avg rating', { exact: true }).count(), 0);
  await page.getByRole('tab', { name: 'Watched', exact: true }).waitFor();

  const title = {
    id: 301, title: 'Episode fixture', releaseDate: '2020-01-01', voteCount: 0,
    genres: [], crew: [], cast: [], providers: [], similar: [], productionCompanies: [],
    seasons: [{ number: 1, title: 'Season 1', count: 3, airDate: '2020-01-01' }],
  };
  const aired = { airDate: '2020-01-01', runtime: 40 };
  const future = { airDate: '9999-01-01', runtime: 40 };
  await page.route(/\/api\/tv\/30[12](\?|$)/, (route) => {
    const url = new URL(route.request().url());
    const upcoming = url.pathname.endsWith('302');
    return route.fulfill({ json: url.searchParams.has('season') ? {
      episodes: [
        { ...(upcoming ? future : aired), number: 1, title: 'First' },
        { ...(upcoming ? future : aired), number: 2, title: 'Second' },
        { ...future, number: 3, title: 'Third' },
      ],
    } : {
      ...title, id: upcoming ? 302 : 301,
      releaseDate: upcoming ? future.airDate : title.releaseDate,
    } });
  });
  const firstSave = Promise.withResolvers();
  const writes = [];
  let libraryReads = 0;
  page.on('request', (request) => {
    if (request.method() === 'GET' && new URL(request.url()).pathname === '/api/library') libraryReads++;
  });
  await page.route('**/api/tv/progress**', async (route) => {
    if (route.request().method() === 'GET') {
      const showId = Number(new URL(route.request().url()).searchParams.get('showId'));
      // A stale catalog date must not make an old log look watched.
      const episodes = showId === 302 ? [{ showId, season: 1, episode: 1, watchedAt: time }] : [];
      return route.fulfill({ json: { shows: [], episodes } });
    }
    const { id: showId, season, episode, watched } = route.request().postDataJSON();
    writes.push([episode, watched]);
    if (writes.length === 1) await firstSave.promise;
    if (!watched) return route.fulfill({ status: 400, json: { error: 'Could not unmark episode.' } });
    return route.fulfill({ json: {
      showId,
      entry: { ...entry, id: 301, movieId: showId, mediaType: 'tv', status: 'watched', tvManuallyWatched: false },
      episodes: [{ showId, season, episode, watchedAt: time }],
    } });
  });

  await page.goto(`${origin}/tv/302`);
  await page.getByText('No episodes have aired yet.', { exact: true }).waitFor();
  await page.getByText('First', { exact: true }).waitFor();
  assert.equal(await page.getByRole('checkbox').count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Mark aired episodes watched' }).count(), 0);
  assert.equal(await page.getByText(/^Watched /).count(), 0);

  await page.goto(`${origin}/tv/301`);
  const first = page.getByRole('checkbox', { name: /^Episode 1: First/ });
  const second = page.getByRole('checkbox', { name: /^Episode 2: Second/ });
  await first.click();
  await page.getByRole('checkbox', { name: /^Episode 1: First/, checked: true }).waitFor();
  const readsBeforeSaves = libraryReads;
  await second.click();
  await page.getByRole('checkbox', { name: /^Episode 2: Second/, checked: true }).waitFor();
  await first.click();
  await page.getByRole('checkbox', { name: /^Episode 1: First/, checked: false }).waitFor();
  firstSave.resolve();
  await page.getByText('Could not unmark episode.', { exact: true }).waitFor();
  assert.equal(await first.getAttribute('aria-checked'), 'true');
  assert.equal(await second.getAttribute('aria-checked'), 'true');
  assert.deepEqual(writes, [[1, true], [2, true], [1, false]]);
  assert.equal(libraryReads, readsBeforeSaves, 'Episode writes do not reload the Library');

  await page.route(/\/api\/movies\/12[23](\?|$)/, (route) => route.fulfill({
    json: {
      ...title, title: 'Fixture film', id: Number(new URL(route.request().url()).pathname.split('/').pop()),
      runtime: 100,
    },
  }));
  const movieSave = Promise.withResolvers();
  await page.route('**/api/library**', async (route) => {
    if (route.request().method() === 'GET') return route.fallback();
    await movieSave.promise;
    return route.fulfill({ status: 400, json: { error: 'Could not mark film watched.' } });
  });
  await page.goto(`${origin}/movie/122`);
  const watched = page.getByRole('button', { name: 'Watched', exact: true });
  await watched.click();
  await page.getByRole('button', { name: 'Watched', exact: true, pressed: true }).waitFor();
  movieSave.resolve();
  await page.getByText('Could not mark film watched.', { exact: true }).waitFor();
  assert.equal(await watched.getAttribute('aria-pressed'), 'false');

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  // Release the independent responses in both orders, holding one back
  // long enough to assert what the user sees between them.
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const libraryReady = Promise.withResolvers();
    const reviewsReady = Promise.withResolvers();
    const movieId = 123;
    const awaitedLibrary = (route) => route.request().method() === 'GET'
      ? libraryReady.promise.then(() => route.fulfill({ json: {
        entries: [{ ...entry, movieId, status: 'watched', favorite: true, watchedAt: time }],
      } }))
      : route.fallback();
    const awaitedReviews = (route) => reviewsReady.promise.then(() => route.fulfill({
      json: { reviews: [{ ...review, movieId, isMine: true, author: { ...other, id: user.id } }] },
    }));
    const reviewUrl = /\/api\/reviews\?movieId=123&/;
    await page.route('**/api/library**', awaitedLibrary);
    await page.route(reviewUrl, awaitedReviews);
    try {
      await page.goto(`${origin}/movie/123`);
      await page.getByRole('heading', { name: 'Fixture film', exact: true }).waitFor();
      const watchSlot = page.getByLabel('Loading watched', { exact: true });
      const slot = await watchSlot.boundingBox();
      assert.ok(slot, 'The title renders promptly and reserves its watched action');
      const libraryFirst = width === 390;
      const firstResponse = page.waitForResponse((response) => response.url().includes(
        libraryFirst ? '/api/library?' : '/api/reviews?movieId=123&',
      ));
      (libraryFirst ? libraryReady : reviewsReady).resolve();
      await firstResponse;
      await watchSlot.waitFor();
      for (const name of ['Watched', 'Watchlist', 'Review', 'Edit review', 'Add to favourites']) {
        assert.equal(await page.getByRole('button', { name, exact: true }).count(), 0, name);
      }
      (libraryFirst ? reviewsReady : libraryReady).resolve();
      const ready = page.getByRole('button', { name: 'Watched', exact: true, pressed: true });
      await ready.waitFor();
      await page.getByRole('button', { name: 'Edit review', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Remove from favourites', exact: true }).waitFor();
      const actual = await ready.boundingBox();
      assert.ok(actual && ['x', 'y', 'width', 'height'].every(
        (dimension) => Math.abs(actual[dimension] - slot[dimension]) <= 1,
      ), `Watched action stays in place at ${width}px`);
    } finally {
      libraryReady.resolve();
      reviewsReady.resolve();
      await page.unroute(reviewUrl, awaitedReviews);
      await page.unroute('**/api/library**', awaitedLibrary);
    }
  }
  await cdp.detach();
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto(`${origin}/feed`);
  await page.getByRole('button', { name: 'Review options' }).click();
  await page.getByRole('button', { name: 'Report review' }).click();
  await page.getByText('Thanks for the report.', { exact: false }).waitFor();
  assert.equal(reports, 1);

  const settingsRead = (route) => route.fulfill({ status: 503, json: { error: 'Settings offline' } });
  await page.route('**/api/settings', settingsRead);
  await page.goto(`${origin}/settings`);
  await page.getByText('Settings offline', { exact: true }).waitFor();
  assert.equal(await page.getByRole('switch').count(), 0);
  await page.unroute('**/api/settings', settingsRead);
  await page.getByRole('button', { name: 'Retry loading privacy settings', exact: true }).click();
  await page.getByText('Release reminders', { exact: true }).waitFor();
  await page.getByRole('button', { name: /Download my data/ }).click();
  const confirmPassword = page.getByLabel('Confirm your password', { exact: true });
  await confirmPassword.fill('wrong');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await page.getByText('That password is incorrect.', { exact: true }).waitFor();
  await confirmPassword.fill('FixturePassword123!');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const file = await download;
  assert.equal(file.suggestedFilename(), 'cineyra-export.json');
  const exported = JSON.parse(await readFile(await file.path(), 'utf8'));
  assert.equal(exported.entries[0].title, entry.title);
  assert.equal(exported.schemaVersion, 1);
  await page.goto(`${origin}/library`);
  await page.getByText('Fixture film', { exact: true }).waitFor();
  await page.getByRole('tab', { name: 'Profile' }).click();
  signOutOffline = true;
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByText('Sign out', { exact: true }).click();
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByText('Your watchlist, watched films and ratings.', { exact: true }).waitFor();
  await page.getByRole('tab', { name: 'Library', selected: true }).waitFor();
  assert.equal(await page.getByText('Fixture film', { exact: true }).count(), 0);

  // The server never heard about that sign-out: a reload must not undo it,
  // and must finish it once the connection is back.
  assert.equal(signedIn, true);
  await page.reload();
  await page.getByText('Your watchlist, watched films and ratings.', { exact: true }).waitFor();
  assert.equal(await page.getByText('Fixture film', { exact: true }).count(), 0);
  signOutOffline = false;
  const finished = page.waitForResponse((response) => response.url().endsWith('/sign-out'));
  await page.reload();
  await finished;
  assert.equal(signedIn, false);
  await page.getByText('Your watchlist, watched films and ratings.', { exact: true }).waitFor();

  for (const width of [320, 390, 840, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/discover', '/sign-in']) {
      await page.goto(`${origin}${path}`);
      const target = path === '/sign-in'
        ? page.getByRole('button', { name: 'Show password' })
        : page.getByRole('tab', { name: 'Home', exact: true });
      await target.waitFor();
      await page.getByRole('heading').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      const box = await target.boundingBox();
      assert.ok(box?.height >= 48, `${path} touch target at ${width}px`);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.equal(scrollWidth, width, `${path} page width at ${width}px`);
    }
  }
  assert.deepEqual(pageErrors, [], 'No browser errors during hydration and navigation');
  console.log('Production web smoke passed: catalog, sign-in, tags, reminders, library, reports, export, sign-out, and responsive layouts.');
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  await rm(directory, { recursive: true, force: true });
}
