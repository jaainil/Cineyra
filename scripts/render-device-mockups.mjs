/**
 * Render device mockup posters from store-assets/mockup-template/index.html
 * (built on the openDesign `mobile-app` skill seed: pixel-accurate iPhone
 * frame with Dynamic Island, SVG status bar and home indicator).
 *
 * Captures each slide at Google Play (1080x1920) and App Store iPhone
 * 6.9" (1320x2868) sizes into the mockups/ folders, replacing the PIL
 * flat-frame posters (kept under mockups-flat/).
 *
 * Run: node scripts/render-device-mockups.mjs
 * Requires raw captures: scripts/capture-store-screenshots.mjs
 */
import { mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const SLIDES = ['01-home', '02-movie', '03-discover', '04-mood-match', '05-library', '06-feed', '07-profile', '08-sign-in'];
const TARGETS = [
  { label: 'play', w: 1080, h: 1920, out: 'store-assets/play/mockups' },
  { label: 'apple-iphone', w: 1320, h: 2868, out: 'store-assets/apple/iphone/mockups' },
];
const template = resolve('store-assets/mockup-template/index.html');

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
try {
  for (const target of TARGETS) {
    await mkdir(target.out, { recursive: true });
    const page = await browser.newPage({ viewport: { width: target.w, height: target.h }, deviceScaleFactor: 1 });
    for (const screen of SLIDES) {
      const raw = resolve(`store-assets/raw-captures/phone/${screen}.png`);
      if (!existsSync(raw)) { console.warn('skip missing', raw); continue; }
      await page.goto(`file://${template}?screen=${screen}`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const img = page.locator('#capture');
      await img.waitFor();
      await page.evaluate(() => {
        const el = document.getElementById('capture');
        return el.complete && el.naturalWidth > 0 ? true : new Promise((res) => { el.onload = () => res(true); });
      });
      await page.waitForTimeout(350);
      const file = resolve(target.out, `${screen}.png`);
      await page.screenshot({ path: file });
      console.log(target.label, file);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
console.log('Device mockups done.');
