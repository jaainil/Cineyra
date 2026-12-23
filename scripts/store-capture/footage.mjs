// Frame-exact screen recordings of the real app for the App Store previews.
//   node scripts/store-capture/footage.mjs iphone|ipad <scene> <outDir>
// Time inside the page is virtual: each step advances timers and CSS animations by one frame, then
// takes a picture, so playback is a steady 30 fps however long a frame takes to draw.
import { mkdir, writeFile } from 'node:fs/promises';
import { openDevice, statusBar, visit } from './device.mjs';

const [name, sceneName, out] = process.argv.slice(2);
const phone = name === 'iphone';
// 886x1920 and 1200x1600, the sizes App Store Connect accepts for previews.
const viewport = phone ? { width: 443, height: 960 } : { width: 1032, height: 1376 };
const scale = phone ? 2 : 1200 / 1032;
const LONG_TAKE = 9000;
let watched = false;
const onApi = async (url, request) => {
  if (sceneName !== 'rate' || !url.pathname.startsWith('/api/library')) return null;
  const data = await (await fetch(`http://127.0.0.1:8787${url.pathname}`)).json();
  if (request.method() !== 'GET') { watched = true; return { entry: data.entries[0] }; }
  return watched ? data : { ...data, entries: data.entries.filter((entry) => entry.movieId !== LONG_TAKE) };
};

const { browser, page, cdp, errors } = await openDevice(name, { viewport, scale, onApi });
await mkdir(out, { recursive: true });
await page.clock.install();

let frame = 0;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const pointer = { x: 0, y: 0, down: 0 };
let caption = null;

async function step(count = 1, each, record = true) {
  for (let i = 0; i < count; i++) {
    await each?.((i + 1) / count);
    await page.clock.runFor(frame % 3 === 2 ? 34 : 33);
    const age = caption ? frame - caption.from : 0;
    const left = caption?.until ? caption.until - frame : 99;
    await page.evaluate(({ pointer, text, alpha, rise }) => {
      const seen = (window.__seen ??= new WeakSet());
      for (const animation of document.getAnimations()) {
        if (!seen.has(animation)) { seen.add(animation); animation.pause(); animation.currentTime ??= 0; continue; }
        const next = Number(animation.currentTime) + 1000 / 30;
        const end = animation.effect.getComputedTiming().endTime;
        if (next >= end && Number.isFinite(end)) animation.finish(); else animation.currentTime = next;
      }
      const dot = document.getElementById('touch');
      dot.style.opacity = pointer.down;
      dot.style.transform = `translate(${pointer.x - 24}px, ${pointer.y - 24}px) scale(${1.35 - 0.35 * pointer.down})`;
      const box = document.getElementById('caption');
      box.style.opacity = alpha;
      if (box.firstChild.innerHTML !== text) box.firstChild.innerHTML = text;
      box.firstChild.style.transform = `translateY(${rise}px)`;
    }, {
      pointer, text: caption?.text ?? '',
      alpha: caption ? Math.max(0, Math.min(1, age / 9, left / 8)) : 0,
      rise: caption ? 22 * (1 - ease(Math.min(1, age / 12))) : 0,
    });
    if (!record) continue;
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 96 });
    await writeFile(`${out}/${String(frame++).padStart(4, '0')}.jpg`, Buffer.from(data, 'base64'));
  }
}
const say = (text) => { caption = { text, from: frame }; };
const hush = () => { if (caption) caption.until = frame + 8; };
async function centre(locator) {
  const box = await locator.boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
}
async function touch(x, y) {
  Object.assign(pointer, { x, y });
  await step(4, (t) => { pointer.down = t; });
}
async function lift() { await step(5, (t) => { pointer.down = 1 - t; }); }
async function tap(locator, { cut = false } = {}) {
  const [x, y] = await centre(locator);
  await touch(x, y);
  await page.mouse.move(x, y); await page.mouse.down(); await step(3); await page.mouse.up();
  if (cut) { // straight cut to the next screen
    await land(700); pointer.down = 0; await step(24, null, false); await land(300); await step(8, null, false);
  } else await lift();
}
async function scroll(distance, frames) {
  await page.evaluate(() => {
    window.__pane = [...document.querySelectorAll('div')].filter((el) => el.offsetParent && el.clientHeight > innerHeight * 0.5
      && el.scrollHeight > el.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(el).overflowY)).at(-1);
    window.__start = window.__pane.scrollTop;
  });
  await step(frames, (t) => page.evaluate((y) => { window.__pane.scrollTop = window.__start + y; }, distance * ease(t)));
}
// Network answers arrive in real time; let them land without recording.
async function land(ms = 500) { await page.waitForTimeout(ms); }

async function open(path) {
  await visit(page, path);
  await overlay();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 2000));
}
async function overlay() {
  await statusBar(page, name);
  await page.evaluate((phone) => {
    const add = (id, css, html = '') => {
      const el = document.createElement('div');
      el.id = id; el.style.cssText = `position:fixed;pointer-events:none;${css}`; el.innerHTML = html;
      document.body.append(el);
    };
    add('caption', `z-index:99990;left:0;right:0;bottom:0;height:${phone ? 300 : 340}px;opacity:0;display:flex;align-items:flex-end;
      justify-content:center;text-align:center;padding:0 24px ${phone ? 50 : 60}px;box-sizing:border-box;
      background:linear-gradient(transparent, rgba(12,12,13,.93) 48%, #0c0c0d 78%)`,
    `<div style="font:${phone ? '46px/48px' : '76px/80px'} InstrumentSerif_400Regular;letter-spacing:-.012em;color:#FAF3E9;text-wrap:balance"></div>`);
    add('touch', `z-index:99998;left:0;top:0;width:48px;height:48px;border-radius:50%;opacity:0;background:rgba(255,255,255,.38);
      box-shadow:0 0 0 1.5px rgba(255,255,255,.75),0 4px 18px rgba(0,0,0,.4)`);
  }, phone);
}
const em = (text) => `<span style="font-family:InstrumentSerif_400Regular_Italic;color:#F5D9A6">${text}</span>`;
const button = (label) => page.getByRole('button', { name: label, exact: true }).first();

const SCENES = {
  async library() {
    await open('/library');
    await page.getByRole('tab', { name: 'Watched', exact: true }).first().click();
    await land(300); await step(20); frame = 0;
    say(`Every film you watch, in one ${em('diary')}`);
    await step(34); await scroll(phone ? 640 : 420, 84); await step(16);
  },
  async rate() {
    await open(`/movie/${LONG_TAKE}`);
    say(`Mark it ${em('watched')}`);
    await step(38); hush();
    await tap(button('Watched'));
    await land(); await step(46);
    await tap(page.getByRole('button', { name: 'Perfection, write a review' }), { cut: true });
    await step(14);
    say(`Say how it ${em('really')} was`);
    const [x1, y] = await centre(button('Rate 1 out of 10'));
    const [x9] = await centre(button('Rate 9 out of 10'));
    await touch(x1, y);
    await page.mouse.move(x1, y); await page.mouse.down();
    await step(38, async (t) => { pointer.x = x1 + (x9 - x1) * ease(t); await page.mouse.move(pointer.x, y); });
    await page.mouse.up(); await lift(); await step(44);
  },
  async mood() {
    await open('/for-you');
    say(`Pick a mood. Get a ${em('film.')}`);
    await step(26);
    for (const chip of ['Heartfelt', 'Tense', 'Partner']) { await tap(button(chip)); await step(5); }
    hush(); await step(10);
    const show = page.getByRole('button', { name: 'Show my matches' });
    if (phone) await scroll(150, 16);
    await tap(show); await land(); await step(6);
    await scroll(phone ? 805 : 560, 44); await step(48);
  },
  async calendar() {
    await open('/calendar');
    say(`Know what’s ${em('coming')}, day by day`);
    await step(44); hush(); await step(6);
    await tap(page.getByText('27', { exact: true }).first());
    await step(66);
  },
  async profile() {
    await open('/profile');
    say(`See your taste take ${em('shape')}`);
    await step(34); await scroll(phone ? 210 : 150, 46); await step(40);
  },
  // Ten seconds that end where they start, for the looping search-results video.
  async loop() {
    await open('/library');
    await page.getByRole('tab', { name: 'Watched', exact: true }).first().click();
    await land(300); await step(20); frame = 0;
    await page.evaluate(() => { window.__pane = [...document.querySelectorAll('div')].filter((el) => el.offsetParent && el.clientHeight > innerHeight * 0.5 && el.scrollHeight > el.clientHeight + 40).at(-1); });
    await step(300, (t) => page.evaluate((y) => { window.__pane.scrollTop = y; }, 620 * (0.5 - 0.5 * Math.cos(2 * Math.PI * t))));
  },
};
await SCENES[sceneName]();
await browser.close();
if (errors.length) throw new Error(errors.join('\n'));
console.log(name, sceneName, frame, 'frames');
