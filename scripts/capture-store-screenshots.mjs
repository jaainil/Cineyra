/**
 * Capture raw store screenshots from a local production web export.
 *
 * The live site is not used: the app is exported with EXPO_NO_DOTENV=1 and
 * served locally (same pattern as scripts/test-web.mjs). API routes that
 * need a session are fulfilled with fixtures built from the real bundled
 * TMDB catalog (src/data/catalog.json), and TMDB poster/backdrop images are
 * allowed through so screens look like the real app.
 *
 * Output:
 *   store-assets/raw-captures/phone/*.png    1080x1920  (Google Play phone)
 *   store-assets/raw-captures/tablet/*.png   2048x2732  (App Store iPad 13")
 *
 * Run: node scripts/capture-store-screenshots.mjs
 * Requires: playwright chromium (`npx playwright install chromium`).
 */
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
await new Promise((res) => socket.close(res));
const origin = `http://127.0.0.1:${port}`;
await mkdir('.expo', { recursive: true });
const directory = await mkdtemp(resolve('.expo/store-shots-'));
const output = join(directory, 'dist');
const env = {
  ...process.env, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', CI: '1',
  EXPO_PUBLIC_APP_ORIGIN: origin, EXPO_PUBLIC_NEON_AUTH_URL: `${origin}/fixture-auth`,
  EXPO_PUBLIC_API_URL: origin, EXPO_PUBLIC_SENTRY_DSN: '',
};
for (const k of ['DATABASE_URL', 'NEON_AUTH_BASE_URL', 'NEON_AUTH_JWKS_URL', 'TMDB_API_KEY', 'OPENROUTER_API_KEY']) delete env[k];
const expo = (...args) => spawn(process.execPath, ['node_modules/expo/bin/cli', ...args], { env, stdio: 'inherit' });

// --- fixtures from the real bundled catalog -------------------------------
const catalog = JSON.parse(await readFile('src/data/catalog.json', 'utf8'));
const normalize = (m) => ({
  id: m.id, mediaType: 'movie', title: m.title, overview: m.overview ?? '',
  posterPath: m.poster_path ?? null, backdropPath: m.backdrop_path ?? null,
  releaseDate: m.release_date ?? null, voteAverage: m.vote_average ?? 0,
  voteCount: m.vote_count ?? 0, genreIds: m.genre_ids ?? [],
  originalLanguage: m.original_language ?? 'en', popularity: m.popularity ?? 0,
});
const movies = catalog.movies.map(normalize);
const pick = (title, fallbackIndex) =>
  movies.find((m) => m.title.toLowerCase().includes(title.toLowerCase()) && m.posterPath) ??
  movies[fallbackIndex];
const hero = pick('The Dark Knight', 3) ?? movies[3];
const detailMovie = hero;
const railA = movies.filter((m) => m.posterPath && m.backdropPath && m.voteCount > 0).slice(0, 10);
const railB = movies.filter((m) => m.posterPath && m.id !== hero.id).slice(10, 20);

const now = new Date().toISOString();
const user = { id: '00000000-0000-4000-8000-000000000001', name: 'Aarav Mehta', email: 'viewer@example.test', emailVerified: true };
const taste = {
  country: 'IN', genres: [{ id: 18, name: 'Drama' }, { id: 28, name: 'Action' }, { id: 53, name: 'Thriller' }],
  directors: [{ id: 777, name: 'Denis Villeneuve', profilePath: null }],
  moods: ['tense', 'emotional'], languages: ['en', 'hi'], industries: ['Hollywood', 'Bollywood'],
  onboardingCompleted: true, discoveryLevel: 35,
};
const profile = {
  ...user, username: 'aaravwatches', displayName: 'Aarav Mehta', bio: null, avatarUrl: null,
  favorites: railB.slice(0, 3).map((m, i) => ({ id: 900 + i, movieId: m.id, mediaType: 'movie', title: m.title, posterPath: m.posterPath, releaseDate: m.releaseDate, status: 'watched', rating: 10, favorite: true, watchedAt: now, runtime: 140, updatedAt: now })),
  reviews: [],
  stats: { watched: 128, watchlist: 24, reviews: 31, favorites: 12, watchMinutes: 18420 },
  taste, showWatchTime: true,
};
const libraryEntries = [
  ...railB.slice(0, 2).map((m, i) => ({ id: 700 + i, movieId: m.id, mediaType: 'movie', title: m.title, posterPath: m.posterPath, releaseDate: m.releaseDate, status: 'watched', rating: i ? 8 : 10, favorite: i === 0, watchedAt: now, runtime: 142, updatedAt: now })),
  ...railA.slice(2, 6).map((m, i) => ({ id: 710 + i, movieId: m.id, mediaType: 'movie', title: m.title, posterPath: m.posterPath, releaseDate: m.releaseDate, status: 'watchlist', rating: null, favorite: false, watchedAt: null, runtime: 128, updatedAt: now })),
];
const author = { id: '00000000-0000-4000-8000-000000000002', username: 'meera.films', displayName: 'Meera Kapoor', avatarUrl: null };
const reviewsFixture = [{
  id: 1, movieId: detailMovie.id, mediaType: 'movie', title: detailMovie.title,
  posterPath: detailMovie.posterPath, releaseDate: detailMovie.releaseDate,
  rating: 9, body: 'A towering, terrifying piece of cinema. The kind of film that stays with you for weeks — every frame feels engineered to make your hands sweat.',
  genreRatings: {}, vibes: ['tense'], verdict: 'perfection', tagged: [],
  author, likeCount: 128, likedByMe: false, isMine: false, createdAt: now, updatedAt: now,
}, {
  id: 2, movieId: railA[4].id, mediaType: 'movie', title: railA[4].title,
  posterPath: railA[4].posterPath, releaseDate: railA[4].releaseDate,
  rating: 8, body: 'Funny, heartfelt and quietly devastating in the best way. Booked it twice.',
  genreRatings: {}, vibes: ['emotional'], verdict: 'go_for_it', tagged: [],
  author: { id: '00000000-0000-4000-8000-000000000003', username: 'kabirframes', displayName: 'Kabir Shah', avatarUrl: null },
  likeCount: 64, likedByMe: false, isMine: false, createdAt: now, updatedAt: now,
}];
const recommendations = {
  requestId: 'store-shots', modelVersion: 'taste-engine-v2', personalized: true,
  hero: { ...hero, reason: 'Because you loved tense crime sagas' },
  heroReason: 'Because you loved tense crime sagas',
  rails: [
    { key: 'foryou', title: 'For you', eyebrow: 'Built from your Taste DNA', movies: railA.slice(0, 8).map((m) => ({ ...m, reason: 'Trending with Cineyra members' })) },
    { key: 'more', title: 'More like this', eyebrow: 'Because you watched The Dark Knight', movies: railB.slice(0, 8).map((m) => ({ ...m, reason: 'Popular with Cineyra members' })) },
  ],
  taste,
  tasteDna: {
    sampleSize: 86, confidence: 0.82,
    genres: [{ key: 'drama', label: 'Drama', affinity: 0.9, confidence: 0.9, count: 42 }, { key: 'thriller', label: 'Thriller', affinity: 0.84, confidence: 0.8, count: 31 }, { key: 'scifi', label: 'Sci-Fi', affinity: 0.78, confidence: 0.7, count: 22 }],
    emotions: [{ key: 'tense', label: 'Tense', affinity: 0.88, confidence: 0.8, count: 35 }],
    industries: [], languages: [], negativeGenres: [], updatedAt: now,
  },
};

let server; let browser;
try {
  const [code] = await once(expo('export', '--platform', 'web', '--output-dir', output), 'exit');
  if (code !== 0) throw new Error('Expo web export failed');
  server = expo('serve', output, '--port', String(port));
  for (let attempt = 0; attempt < 40; attempt++) {
    if (server.exitCode !== null) throw new Error(`Expo serve exited ${server.exitCode}`);
    const health = await fetch(`${origin}/api/health`).catch(() => null);
    if (health) break;
    await delay(250);
  }

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  let signedIn = false;

  async function wire(page) {
    await page.route('**/fixture-auth/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/sign-in/email')) { signedIn = true; return route.fulfill({ json: { token: 'fixture-session', user } }); }
      if (path.endsWith('/sign-out')) { signedIn = false; return route.fulfill({ json: { success: true } }); }
      return route.fulfill({ json: signedIn ? { user, session: { id: 'fixture', token: 'fixture-jwt', userId: user.id, expiresAt: now } } : null });
    });
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path === '/api/movies/home' || /^\/api\/movies\/\d+$/.test(path)) return route.continue();
      if (path === '/api/movies/discover' || path === '/api/search' || path === '/api/movies/search') {
        return route.fulfill({ json: { page: 1, totalPages: 1, totalResults: 18, results: [...railA, ...railB].slice(0, 18), source: 'offline', fuzzy: false } });
      }
      if (path === '/api/reviews') return route.fulfill({ json: { reviews: reviewsFixture } });
      if (path === '/api/recommendations') return route.fulfill({ json: recommendations });
      if (path === '/api/recommendations/contextual') return route.fulfill({ json: { requestId: 'x', modelVersion: 'v2', context: { moods: ['tense'], maxRuntime: 150, company: 'solo', exploration: 35 }, items: railA.slice(0, 8).map((m) => ({ ...m, reason: 'Matches your mood' })), tasteDna: recommendations.tasteDna } });
      if (!signedIn) return route.fulfill({ status: 401, json: { error: 'Sign in to continue' } });
      const fixtures = {
        '/api/library': { entries: libraryEntries },
        '/api/profile': { profile },
        '/api/notifications': { notifications: [], count: 0 },
        '/api/settings': { profileVisibility: 'public', allowTagging: true, showWatchTime: true, emailNotifications: true, taggingNotifications: true, releaseReminders: true },
        '/api/blocks': { users: [] },
        '/api/collections': { collections: [] },
        '/api/tv/catalog': { shows: [] },
        '/api/movies/interest': { window: url.searchParams.get('window') ?? 'week', source: 'offline', movies: railA.slice(0, 12).map((m, i) => ({ ...m, communityCount: 42 - i * 3 })) },
        '/api/tv/new-releases': { items: [], source: 'offline' },
      };
      const hit = fixtures[path];
      if (hit) return route.fulfill({ json: hit });
      return route.fulfill({ json: {} });
    });
    // Allow TMDB images; block everything else external.
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:|image\.tmdb\.org)/, (route) => route.abort());
    await page.addInitScript(() => {
      const style = document.createElement('style');
      style.textContent = '*{scrollbar-width:none!important}::-webkit-scrollbar{display:none!important}';
      document.documentElement.appendChild(style);
    });
  }

  async function shot(page, url, file, waitText) {
    await page.goto(`${origin}${url}`, { waitUntil: 'domcontentloaded' });
    if (waitText) await page.getByText(waitText, { exact: false }).first().waitFor({ timeout: 20000 }).catch(() => {});
    await delay(2800);
    await page.evaluate(() => window.scrollTo(0, 0));
    await delay(400);
    await page.screenshot({ path: file });
    console.log('captured', file);
  }

  // ---- phone (1080x1920) ----
  const phoneDir = resolve('store-assets/raw-captures/phone');
  await mkdir(phoneDir, { recursive: true });
  const phone = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
  const page = await phone.newPage();
  await wire(page);

  // sign-in screen first (signed out), then sign in with the fixture user
  await shot(page, '/sign-in?mode=signin', join(phoneDir, '08-sign-in.png'), 'Welcome back');
  await page.getByPlaceholder('you@example.com or @username').fill(user.email);
  await page.getByPlaceholder('Your password').fill('FixturePassword123!');
  await page.getByText('Welcome back', { exact: true }).click();
  await page.waitForURL((u) => u.pathname !== '/sign-in', { timeout: 20000 }).catch(() => {});
  await delay(1500);

  await shot(page, '/', join(phoneDir, '01-home.png'));
  await shot(page, `/movie/${detailMovie.id}`, join(phoneDir, '02-movie.png'), detailMovie.title);
  await shot(page, '/discover', join(phoneDir, '03-discover.png'));
  await shot(page, '/for-you', join(phoneDir, '04-mood-match.png'));
  await shot(page, '/feed', join(phoneDir, '06-feed.png'), reviewsFixture[0].body.slice(0, 24));
  await shot(page, '/library', join(phoneDir, '05-library.png'));
  await shot(page, '/profile', join(phoneDir, '07-profile.png'), 'Aarav Mehta');
  await phone.close();

  // ---- tablet (2048x2732) ----
  const tabletDir = resolve('store-assets/raw-captures/tablet');
  await mkdir(tabletDir, { recursive: true });
  const tablet = await browser.newContext({ viewport: { width: 1024, height: 1366 }, deviceScaleFactor: 2 });
  const tpage = await tablet.newPage();
  await wire(tpage);
  signedIn = false;
  await tpage.goto(`${origin}/sign-in?mode=signin`, { waitUntil: 'domcontentloaded' });
  await tpage.getByPlaceholder('you@example.com or @username').waitFor({ timeout: 20000 });
  await tpage.getByPlaceholder('you@example.com or @username').fill(user.email);
  await tpage.getByPlaceholder('Your password').fill('FixturePassword123!');
  await tpage.getByText('Welcome back', { exact: true }).click();
  await tpage.waitForURL((u) => u.pathname !== '/sign-in', { timeout: 20000 }).catch(() => {});
  await delay(1500);
  await shot(tpage, '/', join(tabletDir, '01-home.png'));
  await shot(tpage, `/movie/${detailMovie.id}`, join(tabletDir, '02-movie.png'), detailMovie.title);
  await shot(tpage, '/discover', join(tabletDir, '03-discover.png'));
  await shot(tpage, '/feed', join(tabletDir, '06-feed.png'), reviewsFixture[0].body.slice(0, 24));
  await tablet.close();
  console.log('All raw captures done.');
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  await rm(directory, { recursive: true, force: true });
}
