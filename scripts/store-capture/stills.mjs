// node scripts/store-capture/stills.mjs iphone|ipad|android|tablet   ->  .expo/store-captures/<device>/*.png
import { mkdir } from 'node:fs/promises';
import { openDevice, settle, statusBar, visit } from './device.mjs';

const name = process.argv[2] ?? 'iphone';
const out = `.expo/store-captures/${name}`;
await mkdir(out, { recursive: true });

const review = new URLSearchParams({
  movieId: '9000', mediaType: 'movie', title: 'The Long Take', posterPath: '/v2/p9000.jpg', releaseDate: '2026-12-11',
  rating: '9', verdict: 'perfection', vibes: 'Tense|Slow-burn', genres: 'Drama|Thriller',
  initialBody: 'Slow-burn that earns its ending. I did not move for the last twenty minutes.',
});
const press = (page, label) => page.getByRole('button', { name: label, exact: true }).first().click();
const SCREENS = {
  library: ['/library', (page) => page.getByRole('tab', { name: 'Watched', exact: true }).first().click()],
  mood: ['/for-you', async (page) => { for (const chip of ['Heartfelt', 'Tense', '90–120 min', 'Partner']) await press(page, chip); }],
  review: [`/write-review?${review}`],
  profile: ['/profile'],
  home: ['/'],
  calendar: ['/calendar', (page) => page.getByText('27', { exact: true }).first().click()],
  reel: ['/feed'],
  film: ['/movie/9000'],
};

const { browser, page, errors } = await openDevice(name);
for (const [screen, [path, act]] of Object.entries(SCREENS)) {
  await visit(page, path);
  if (act) { await act(page); await page.mouse.move(0, 0); await settle(page); }
  await statusBar(page, name);
  await page.screenshot({ path: `${out}/${screen}.png` });
}
await browser.close();
if (errors.length) throw new Error(errors.join('\n'));
console.log(name, 'captured');
