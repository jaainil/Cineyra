// Opens the exported app at a real device size, signed in to the demo account.
// Every request stays on this machine: API, auth and posters come from demo_server.py.
import { chromium } from 'playwright';

export const ORIGIN = process.env.CAPTURE_ORIGIN ?? 'http://127.0.0.1:8790';
const DEMO = 'http://127.0.0.1:8787';

export const DEVICES = {
  iphone: { width: 440, height: 956, scale: 3, insets: { top: 62, bottom: 34, left: 0, right: 0 } }, // 1320x2868
  ipad: { width: 1032, height: 1376, scale: 2, insets: { top: 24, bottom: 20, left: 0, right: 0 } }, // 2064x2752
  android: { width: 412, height: 892, scale: 3, insets: { top: 42, bottom: 20, left: 0, right: 0 } },
  tablet: { width: 800, height: 1280, scale: 2, insets: { top: 28, bottom: 20, left: 0, right: 0 } },
};

export async function openDevice(name, { onApi, scale, viewport } = {}) {
  const device = { ...DEVICES[name], ...viewport };
  const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL ?? 'chrome', args: ['--force-color-profile=srgb'] });
  const context = await browser.newContext({
    viewport: { width: device.width, height: device.height },
    deviceScaleFactor: scale ?? device.scale,
    hasTouch: true, locale: 'en-IN', timezoneId: 'Asia/Kolkata', colorScheme: 'dark',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: device.insets });

  const relay = async (route, path, extra = {}) => {
    const request = route.request();
    const response = await fetch(DEMO + path, {
      method: request.method(), body: request.postData() ?? undefined, headers: extra,
    });
    await route.fulfill({
      status: response.status, contentType: response.headers.get('content-type'),
      body: Buffer.from(await response.arrayBuffer()),
    });
  };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => {
    const url = new URL(route.request().url());
    return url.hostname === 'image.tmdb.org' ? relay(route, url.pathname) : route.abort();
  });
  // Expo Router hard-codes zero safe-area insets on web; give it the device's.
  await page.route('**/_expo/static/js/**', async (route) => {
    const response = await route.fetch();
    const { top, right, bottom, left } = device.insets;
    const body = (await response.text()).replaceAll('Object.freeze({top:0,right:0,bottom:0,left:0})',
      `Object.freeze({top:${top},right:${right},bottom:${bottom},left:${left}})`);
    await route.fulfill({ response, body });
  });
  await page.route('**/fixture-auth/**', (route) => relay(
    route, new URL(route.request().url()).pathname.replace('/fixture-auth', '/auth'),
    { cookie: 'session_token=demo' },
  ));
  await page.route(`${ORIGIN}/api/**`, async (route) => {
    const url = new URL(route.request().url());
    const custom = await onApi?.(url, route.request());
    if (custom) return route.fulfill({ json: custom });
    return relay(route, url.pathname + url.search);
  });
  return { browser, page, cdp, errors, device };
}

/** Reach a screen by in-app navigation, so it renders with the device's safe area rather than the server's. */
export async function visit(page, path) {
  await page.goto(`${ORIGIN}/legal/about`);
  await page.waitForLoadState('networkidle');
  await page.evaluate((to) => {
    history.pushState({}, '', to);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, path);
  await page.waitForTimeout(300);
  await settle(page);
}

export async function settle(page, ms = 700) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((img) => {
    const box = img.getBoundingClientRect();
    const visible = box.width && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
    return !visible || img.complete;
  }), null, { polling: 100 });
  await page.waitForTimeout(ms);
  // Reanimated's web entrance leaves the Home hero copy pinned to its pre-font
  // height, so it overlaps the buttons. Native has no such step.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[style*="REA-ENTERING"]')) {
      if (el.style.position === 'absolute' && el.querySelector('h1')) {
        for (const key of ['position', 'top', 'left', 'width', 'height']) el.style[key] = '';
      }
    }
  });
}

/** The parts the system draws itself: clock, signal, battery. */
export async function statusBar(page, name) {
  if (name === 'android' || name === 'tablet') return page.evaluate((top) => {
    const bar = document.createElement('div');
    bar.style.cssText = `position:fixed;z-index:99999;top:0;left:0;right:0;height:${top}px;pointer-events:none;color:#fff;display:flex;
      justify-content:space-between;align-items:center;padding:0 24px;font:14px Manrope_600SemiBold`;
    bar.innerHTML = `<span>9:41</span><svg width="58" height="16" viewBox="0 0 58 16" fill="#fff"><path d="M9 14.500 0 4.300a13.500 13.500 0 0 1 18 0Z"/>
      <path d="M38 1v13H24Z"/><rect x="47" y="0" width="4" height="2" rx=".6"/><rect x="44.500" y="1.600" width="9" height="13.400" rx="1.800"/></svg>`;
    document.body.append(bar);
  }, DEVICES[name].insets.top);
  await page.evaluate(({ phone }) => {
    const bar = document.createElement('div');
    bar.style.cssText = `position:fixed;z-index:99999;top:0;left:0;right:0;pointer-events:none;color:#fff;
      display:flex;justify-content:space-between;align-items:center;font-family:Manrope_700Bold;
      ${phone ? 'height:62px;padding:6px 36px 0 52px;font-size:17px' : 'height:24px;padding:0 18px;font-size:12px'}`;
    const k = phone ? 1 : 0.75;
    bar.innerHTML = `<span>9:41</span><svg width="${72 * k}" height="${14 * k}" viewBox="0 0 72 14" fill="#fff">
      <rect x="0" y="9" width="3.4" height="4" rx="1"/><rect x="5" y="6.4" width="3.4" height="6.6" rx="1"/>
      <rect x="10" y="3.6" width="3.4" height="9.4" rx="1"/><rect x="15" y="1" width="3.4" height="12" rx="1"/>
      <path d="M32 3.2c2.6 0 5 1 6.8 2.7l1.2-1.3A11.600 11.600 0 0 0 32 1.400c-3.100 0-5.900 1.200-8 3.200l1.200 1.300A9.800 9.800 0 0 1 32 3.200Zm0 3.900c1.500 0 2.900.6 3.900 1.600l1.300-1.300A7.400 7.400 0 0 0 32 5.300c-2 0-3.800.8-5.200 2.100l1.300 1.300c1-1 2.400-1.600 3.900-1.600Zm0 3.700-2.300 0 2.300 2.400 2.300-2.400Z"/>
      <rect x="46.500" y="1" width="21.500" height="12" rx="3.600" fill="none" stroke="#fff" stroke-opacity=".45"/>
      <rect x="48.300" y="2.800" width="17.900" height="8.400" rx="2.200"/><rect x="69.300" y="5" width="1.500" height="4" rx=".75" opacity=".5"/></svg>`;
    document.body.append(bar);
  }, { phone: name === 'iphone' });
}
