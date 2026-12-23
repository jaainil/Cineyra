// Draws every App Store and Google Play asset from the captures.   node scripts/store-art/render.mjs <job>
// Jobs: play-phone, play-tablet-7, play-tablet-10, play-feature, iphone, iphone-medium, ipad, header, search, universal, event-card, event-details,
//       and video:<header|search|event-card|event-details|end-iphone|end-ipad>:<from>:<to>:<dir> for a range of frames.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '../..');
const out = `${root}/store-assets/app-store`;
const play = `${root}/store-assets/play-store`;
const captures = `${root}/.expo/store-captures`; // stills.mjs
const fonts = `${root}/node_modules/@expo-google-fonts/instrument-serif`;
const [job, target, from, to, dir] = process.argv[2].split(':');

const IPHONE = [
  { file: '01-diary', sky: 'dusk', screen: 'library', lines: ['Every film you', 'watch, in one *diary*'] },
  { file: '02-mood-match', sky: 'rose', screen: 'mood', lines: ['Pick a mood.', 'Get a *film.*'] },
  { file: '03-rate', sky: 'indigo', screen: 'review', lines: ['Say how it', '*really* was'] },
  { file: '04-taste-dna', sky: 'teal', screen: 'profile', lines: ['See your taste', 'take *shape*'] },
  { file: '05-picked-for-you', sky: 'blue', screen: 'home', lines: ['Picks that come', 'with a *reason*'] },
  { file: '06-calendar', sky: 'violet', screen: 'calendar', lines: ['Know what’s', '*coming*, day by day'] },
  { file: '07-the-reel', sky: 'dawn', screen: 'reel', lines: ['Reviews that say', 'it *straight*'] },
];
const IPAD = IPHONE.map((shot) => shot.screen === 'review' ? { ...shot, file: '03-film-page', screen: 'film', lines: ['See how a film', '*landed*'] } : shot);
// Art safe areas from Apple's creative assets specification. Event media has none published, so the art stays central.
const ART = {
  header: { W: 3840, H: 1646, safe: { x: 1097, y: 493, w: 1646, h: 661 }, sky: ['rose', 'dusk', 'violet'] },
  universal: { W: 5244, H: 2950, safe: { x: 1921, y: 660, w: 1402, h: 962 }, sky: ['rose', 'dusk', 'violet'] },
  'event-card': { W: 3840, H: 2160, safe: { x: 960, y: 480, w: 1920, h: 1120 }, sky: ['indigo', 'violet', 'rose'] },
  'event-details': { W: 2160, H: 3840, safe: { x: 240, y: 980, w: 1680, h: 1420 }, sky: ['violet'] },
};
// Closing seconds of the app previews.
const ENDS = {
  'end-iphone': { W: 886, H: 1920, safe: { x: 93, y: 690, w: 700, h: 640 }, sky: ['dusk'], size: 210, y: 300 },
  'end-ipad': { W: 1200, H: 1600, safe: { x: 200, y: 560, w: 800, h: 640 }, sky: ['dusk'], size: 230, y: 190 },
};
const SEARCH = { W: 3840, H: 2560, safe: { x: 836, y: 765, w: 2168, h: 1030 } };

const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL ?? 'chrome', args: ['--force-color-profile=srgb'] });
const page = await browser.newPage();
page.on('pageerror', (error) => { throw error; });
const data = async (path, type) => `data:${type};base64,${(await readFile(path)).toString('base64')}`;
await page.setContent(`<style>
  @font-face{font-family:'Instrument Serif';src:url(${await data(`${fonts}/400Regular/InstrumentSerif_400Regular.ttf`, 'font/ttf')})}
  @font-face{font-family:'Instrument Serif';font-style:italic;src:url(${await data(`${fonts}/400Regular_Italic/InstrumentSerif_400Regular_Italic.ttf`, 'font/ttf')})}
</style>`);
await page.evaluate(() => Promise.all(['', 'italic '].map((style) => document.fonts.load(`${style}40px 'Instrument Serif'`))));
for (const file of ['scene.js', 'compose.js']) await page.addScriptTag({ path: `${import.meta.dirname}/${file}` });
await page.evaluate(() => {
  window.picture = async (url) => { const img = new Image(); img.src = url; await img.decode(); return img; };
  window.canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  window.encode = (c, type = 'image/png', quality) => new Promise((done) => c.toBlob((blob) => {
    const reader = new FileReader(); reader.onload = () => done(reader.result.split(',')[1]); reader.readAsDataURL(blob);
  }, type, quality));
});
const save = async (path, base64) => { await mkdir(dirname(path), { recursive: true }); 
  const bytes = Buffer.from(base64, 'base64');
  if (!path.endsWith('.png')) return writeFile(path, bytes);
  // App Store Connect rejects PNGs with an alpha channel, which canvas always writes.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'png_pipe', '-i', '-', '-pix_fmt', 'rgb24', path], { input: bytes });
};

const SETS = { iphone: ['iphone', 1320, 2868, IPHONE, 'iphone-6.9'], 'iphone-medium': ['iphone', 1206, 2622, IPHONE, 'iphone-6.3'], ipad: ['ipad', 2064, 2752, IPAD, 'ipad-13'],
  'play-phone': ['android', 1080, 1920, IPHONE, 'phone', play], 'play-tablet-7': ['tablet', 1080, 1920, IPAD, 'tablet-7', play],
  'play-tablet-10': ['tablet', 1620, 2880, IPAD, 'tablet-10', play] };
if (SETS[job]) {
  const [kind, w, H, shots, folder, base = out] = SETS[job];
  const urls = {};
  for (const { screen } of shots) urls[screen] = await data(`${captures}/${kind}/${screen}.png`, 'image/png');
  await page.evaluate(async ({ w, H, kind, shots, urls }) => {
    const images = {};
    for (const [name, url] of Object.entries(urls)) images[name] = await picture(url);
    window.sheet = canvas(w * shots.length, H);
    screenshots(sheet.getContext('2d'), { w, H, kind, shots, images });
  }, { w, H, kind, shots, urls });
  for (const [i, shot] of shots.entries()) {
    await save(`${base}/screenshots/${folder}/${shot.file}.png`, await page.evaluate(({ i, w, H }) => {
      const c = canvas(w, H); c.getContext('2d').drawImage(sheet, -i * w, 0); return encode(c);
    }, { i, w, H }));
  }
} else if (job === 'play-feature') {
  const screen = await data(`${captures}/android/library.png`, 'image/png');
  await save(`${play}/feature-graphic-1024x500.png`, await page.evaluate(async (url) => {
    const big = feature(3072, 1500, await picture(url)), c = canvas(1024, 500), ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(big, 0, 0, 1024, 500); return encode(c);
  }, screen));
} else if (job !== 'video') {
  const path = { header: 'product-page-header-3840x1646', universal: 'universal-5244x2950', search: 'search-results-3840x2560', 'event-card': 'event-card-3840x2160', 'event-details': 'event-details-2160x3840' }[job];
  const folder = job.startsWith('event') ? 'in-app-event' : 'creative';
  const screen = job === 'search' ? await data(`${captures}/iphone/library.png`, 'image/png') : null;
  await save(`${out}/${folder}/${path}.png`, await page.evaluate(async ({ art, screen }) => {
    const c = canvas(art.W, art.H), ctx = c.getContext('2d');
    if (screen) search(art.W, art.H, art.safe)(ctx, await picture(screen));
    else { const scene = keyart(art.W, art.H, art.safe, art.sky); scene.draw(ctx, 0); scene.drawNear(ctx); }
    return encode(c);
  }, { art: job === 'search' ? SEARCH : ART[job], screen }));
} else {
  const FRAMES = 300; // 10 s at 30 fps; frame 300 would equal frame 0
  await page.evaluate(({ art, target }) => {
    window.film = canvas(art.W, art.H); window.pen = film.getContext('2d');
    if (target === 'search') window.paint = search(art.W, art.H, art.safe);
    else { const scene = keyart(art.W, art.H, art.safe, art.sky); window.paint = (ctx, _s, t) => { scene.draw(ctx, t); scene.drawNear(ctx, t); if (art.size) headline(ctx, ['Cineyra'], art.W / 2, art.y, art.size, art.W * 0.9); }; }
  }, { art: target === 'search' ? SEARCH : ART[target] ?? ENDS[target], target });
  for (let frame = Number(from); frame < Number(to); frame++) {
    const screen = target === 'search' ? await data(`${process.env.LOOP_DIR}/${String(frame).padStart(4, '0')}.jpg`, 'image/jpeg') : null;
    await save(`${dir}/${String(frame).padStart(4, '0')}.jpg`, await page.evaluate(async ({ screen, t }) => {
      paint(pen, screen && await picture(screen), t); return encode(film, 'image/jpeg', 0.96);
    }, { screen, t: frame / FRAMES }));
  }
}
await browser.close();
console.log(process.argv[2], 'done');
