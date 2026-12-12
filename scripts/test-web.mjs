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
  const protectedRoute = await fetch(`${origin}/api/ai/ticket`, { method: 'POST', body: '{}' });
  assert.equal(protectedRoute.status, 401, 'Export includes the protected AI handler');

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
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
    if (path === '/api/reports') {
      reports++;
      return route.fulfill({ status: 201, json: { ok: true } });
    }
    if (path === '/api/ai/reel') {
      assert.match(route.request().postDataJSON().image, /^data:image\/jpeg;base64,\/9j\//);
      return route.fulfill({
        json: { movies: [{ id: 33, title: 'Imported fixture', releaseDate: '2025-06-01' }] },
      });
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

  await page.goto(`${origin}/import-reel`);
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload screenshot' }).click();
  await (await picker).setFiles('assets/images/splash-icon.png');
  await page.getByText('Imported fixture', { exact: true }).waitFor();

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

  await page.goto(`${origin}/feed`);
  await page.getByRole('button', { name: 'Review options' }).click();
  await page.getByRole('button', { name: 'Report review' }).click();
  await page.getByText('Thanks for the report.', { exact: false }).waitFor();
  assert.equal(reports, 1);

  await page.goto(`${origin}/settings`);
  await page.getByText('Release reminders', { exact: true }).waitFor();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download my data/ }).click();
  const file = await download;
  assert.equal(file.suggestedFilename(), 'cineyra-export.json');
  const exported = JSON.parse(await readFile(await file.path(), 'utf8'));
  assert.equal(exported.entries[0].title, entry.title);
  assert.equal(exported.schemaVersion, 1);
  await page.goto(`${origin}/library`);
  await page.getByText('Fixture film', { exact: true }).waitFor();
  await page.getByRole('tab', { name: 'Profile' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByText('Sign out', { exact: true }).click();
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByText('Your watchlist, watched films and ratings.', { exact: true }).waitFor();
  assert.equal(await page.getByText('Fixture film', { exact: true }).count(), 0);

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
  console.log('Production web smoke passed: catalog, sign-in, image import, tags, reminders, library, reports, export, sign-out, and responsive layouts.');
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  await rm(directory, { recursive: true, force: true });
}
