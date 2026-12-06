// Full-route click-through audit for Cineyra (fixture auth + intercepted APIs).
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const socket = createServer().listen(0, '127.0.0.1');
await once(socket, 'listening');
const { port } = socket.address();
await new Promise((r) => socket.close(r));
const origin = `http://127.0.0.1:${port}`;
await mkdir('.expo', { recursive: true });
const directory = await mkdtemp(resolve('.expo/cineyra-audit-'));
const output = join(directory, 'dist');
const shots = '/tmp/opencode/audit-shots';
await mkdir(shots, { recursive: true });

const env = {
  ...process.env, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', CI: '1',
  EXPO_PUBLIC_APP_ORIGIN: origin, EXPO_PUBLIC_NEON_AUTH_URL: `${origin}/fixture-auth`,
  EXPO_PUBLIC_API_URL: origin, EXPO_PUBLIC_SENTRY_DSN: '',
};
for (const k of ['DATABASE_URL', 'NEON_AUTH_BASE_URL', 'NEON_AUTH_JWKS_URL', 'TMDB_API_KEY', 'OPENROUTER_API_KEY']) delete env[k];
const expo = (...a) => spawn(process.execPath, ['node_modules/expo/bin/cli', ...a], { env, stdio: 'inherit' });

let server, browser;
const report = [];
try {
  const [code] = await once(expo('export', '--platform', 'web', '--output-dir', output), 'exit');
  if (code !== 0) throw new Error('export failed');
  server = expo('serve', output, '--port', String(port));
  for (let i = 0; i < 40; i++) {
    const h = await fetch(`${origin}/api/health`).catch(() => null);
    if (h) break;
    await delay(250);
  }
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

  const user = { id: '00000000-0000-4000-8000-000000000001', name: 'Fixture Viewer', email: 'viewer@example.test', emailVerified: true };
  const other = { id: '00000000-0000-4000-8000-000000000002', username: 'fixtureauthor', displayName: 'Fixture Author' };
  const time = new Date().toISOString();
  const entry = { id: 1, movieId: 122, mediaType: 'movie', title: 'Fixture film', status: 'watchlist', rating: null, updatedAt: time };
  const review = { id: 1, movieId: 122, mediaType: 'movie', title: 'Fixture film', rating: 8, body: 'Fixture review body for audit.', genreRatings: {}, author: other, likeCount: 0, likedByMe: false, isMine: false, createdAt: time, updatedAt: time };
  const profile = { ...user, username: 'fixtureviewer', displayName: user.name, favorites: [], reviews: [], stats: { watched: 0, watchlist: 0, reviews: 0, favorites: 0, watchMinutes: 0 }, taste: { country: 'CA', genres: [], directors: [], moods: [], languages: [], industries: [], onboardingCompleted: true } };
  const settings = { profileVisibility: 'public', allowTagging: true, showWatchTime: true, emailNotifications: true, taggingNotifications: true, releaseReminders: true };
  let signedIn = false;
  const apiCalls = new Set();

  await page.route('**/fixture-auth/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/sign-in/email')) { signedIn = true; return route.fulfill({ json: { token: 'fixture-session', user } }); }
    if (path.endsWith('/sign-out')) { signedIn = false; return route.fulfill({ json: { success: true } }); }
    return route.fulfill({ json: signedIn ? { user, session: { id: 'fixture', token: 'fixture-jwt', userId: user.id, expiresAt: time } } : null });
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    apiCalls.add(`${route.request().method()} ${path}`);
    // Let public catalog/detail hit the real (offline) server so error states show.
    if (/^\/api\/(movies|tv|people|companies)\//.test(path) && !path.includes('interest') && !path.includes('progress')) return route.continue();
    if (path === '/api/reviews') return route.fulfill({ json: { reviews: [review] } });
    if (!signedIn) return route.fulfill({ status: 401, json: { error: 'Sign in to continue' } });
    const notifications = [{ id: 1, type: 'review_tag', reviewId: 1, movieId: 122, mediaType: 'movie', title: 'Fixture invitation', actor: other, tagStatus: 'pending', createdAt: time }];
    const fixtures = {
      '/api/account/backfill': { filled: 0 },
      '/api/account/export': { schemaVersion: 1, account: { email: user.email }, entries: [entry] },
      '/api/blocks': { users: [] },
      '/api/library': { entries: [entry] },
      '/api/notifications': { notifications, count: 1 },
      '/api/profile': { profile },
      '/api/recommendations': { personalized: false, hero: null, rails: [], taste: profile.taste },
      '/api/settings': { settings },
      '/api/collections': { collections: [] },
      '/api/movies/calendar': { days: [], source: 'offline' },
      '/api/tags': { accepted: true },
      '/api/reports': { ok: true },
    };
    return route.fulfill({ json: fixtures[path] ?? {} });
  });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());

  async function visit(label, path) {
    const errors = [];
    const onConsole = (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`); };
    const onPage = (e) => errors.push(`pageerror: ${String(e).slice(0, 200)}`);
    page.on('console', onConsole); page.on('pageerror', onPage);
    const t0 = Date.now();
    let status = 'ok';
    try {
      await page.goto(origin + path, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await delay(2200);
    } catch (e) { status = `goto-failed: ${String(e).slice(0, 120)}`; }
    const ms = Date.now() - t0;
    const info = await page.evaluate(() => {
      const text = document.body?.innerText ?? '';
      const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
      const buttons = [...document.querySelectorAll('button, [role="button"]')].length;
      return { len: text.length, overflow, buttons, sample: text.replace(/\s+/g, ' ').slice(0, 240) };
    }).catch(() => ({ len: -1, overflow: false, buttons: -1, sample: 'evaluate failed' }));
    const shot = join(shots, `${label}.png`);
    await page.screenshot({ path: shot }).catch(() => {});
    page.off('console', onConsole); page.off('pageerror', onPage);
    report.push({ label, path, ms, status, ...info, errors: [...new Set(errors)].slice(0, 6) });
    console.log(`${label.padEnd(28)} ${String(ms).padStart(6)}ms len=${info.len} btn=${info.buttons} ovf=${info.overflow} err=${errors.length} | ${info.sample.slice(0, 110)}`);
  }

  const signedOut = [
    ['home', '/'], ['discover', '/discover'], ['feed', '/feed'], ['library-out', '/library'],
    ['profile-out', '/profile'], ['foryou-out', '/for-you'], ['calendar-out', '/calendar'],
    ['collections-out', '/collections'], ['notifications-out', '/notifications'], ['settings-out', '/settings'],
    ['sign-in', '/sign-in'], ['forgot', '/forgot-password'], ['reset', '/reset-password'],
    ['verify', '/verify-email'], ['onboarding', '/onboarding'],
    ['legal-about', '/legal/about'], ['legal-privacy', '/legal/privacy'], ['legal-terms', '/legal/terms'],
    ['legal-delete-account', '/legal/delete-account'],
    ['movie-detail', '/movie/122'], ['tv-detail', '/tv/1396'], ['person', '/person/287'],
    ['company', '/company/420'], ['collection-10', '/collection/10'], ['user-public', '/user/fixtureauthor'],
    ['import-reel', '/import-reel'], ['scan-ticket', '/scan-ticket'], ['write-review', '/write-review?movieId=122&title=Fixture%20film'],
    ['not-found', '/definitely-not-a-route'],
  ];
  for (const [label, path] of signedOut) await visit(label, path);

  // Sign in via the UI like a user would.
  await page.goto(`${origin}/sign-in?mode=signin`);
  await page.getByLabel('Email or username', { exact: true }).fill(user.email);
  await page.getByPlaceholder('Your password').fill('FixturePassword123!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((u) => u.pathname !== '/sign-in', { timeout: 15000 }).catch(() => {});
  await delay(1500);

  const signedInRoutes = [
    ['home-in', '/'], ['discover-in', '/discover'], ['feed-in', '/feed'], ['library-in', '/library'],
    ['profile-in', '/profile'], ['foryou-in', '/for-you'], ['calendar-in', '/calendar'],
    ['collections-in', '/collections'], ['notifications-in', '/notifications'], ['settings-in', '/settings'],
    ['user-mine', '/user/fixtureviewer'], ['onboarding-in', '/onboarding'], ['library-sheet', '/library-sheet'],
  ];
  for (const [label, path] of signedInRoutes) await visit(label, path);

  // Interactive spot-checks signed in.
  console.log('\n--- interactions ---');
  const interact = async (name, fn) => { try { await fn(); console.log(`OK   ${name}`); } catch (e) { console.log(`FAIL ${name}: ${String(e).slice(0, 160)}`); } };
  await interact('discover search typing', async () => {
    await page.goto(`${origin}/discover`); await delay(1500);
    const input = page.locator('input').first();
    await input.click(); await input.fill('Inception'); await delay(1800);
  });
  await interact('home tab bar -> discover', async () => {
    await page.goto(`${origin}/`); await delay(1500);
    await page.getByText('Discover', { exact: false }).first().click(); await delay(1200);
  });
  await interact('settings toggles present', async () => {
    await page.goto(`${origin}/settings`); await delay(1500);
    await page.getByText('Release reminders', { exact: true }).waitFor({ timeout: 5000 });
  });

  console.log('\n--- api calls seen ---');
  [...apiCalls].sort().forEach((c) => console.log(' ', c));
  const { writeFile } = await import('node:fs/promises');
  await writeFile('/tmp/opencode/audit-report.json', JSON.stringify({ report, apiCalls: [...apiCalls].sort(), screenshots: shots }, null, 2));
  console.log(`\nScreenshots: ${shots}\nReport: /tmp/opencode/audit-report.json`);
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) { const ex = once(server, 'exit'); server.kill(); await ex; }
  await rm(directory, { recursive: true, force: true });
}
