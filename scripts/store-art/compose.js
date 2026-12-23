// Layouts built on scene.js. Runs in the page that render.mjs opens.
const FONT = "'Instrument Serif'";

/** Headline lines: *word* is set in gold italic. Shrinks to fit `max` px. */
function headline(ctx, lines, x, y, size, max, align = 'center') {
  const parts = (line) => line.split('*').map((text, i) => ({ text, em: i % 2 === 1 })).filter((p) => p.text);
  const set = (em) => { ctx.font = `${em ? 'italic ' : ''}400 ${size}px ${FONT}`; ctx.letterSpacing = `${-0.012 * size}px`; };
  const width = (line) => parts(line).reduce((sum, p) => { set(p.em); return sum + ctx.measureText(p.text).width; }, 0);
  const widest = Math.max(...lines.map(width));
  if (widest > max) size *= max / widest;
  ctx.save(); ctx.textBaseline = 'alphabetic'; ctx.shadowColor = 'rgba(10,4,12,.35)'; ctx.shadowBlur = size * 0.22;
  lines.forEach((line, i) => {
    let cx = align === 'center' ? x - width(line) / 2 : x;
    for (const p of parts(line)) { set(p.em); ctx.fillStyle = p.em ? '#FFDFA3' : '#FFF8EC'; ctx.fillText(p.text, cx, y + (i + 0.78) * size * 1.0); cx += ctx.measureText(p.text).width; }
  });
  ctx.restore();
  return size;
}

function rounded(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

/** A plain dark device around a real capture. */
function device(ctx, image, x, y, w, kind, tilt = 0) {
  const phone = kind === 'iphone', slab = kind === 'android', handset = phone || slab, bezel = w * (handset ? 0.026 : 0.022), sw = w - bezel * 2, sh = (sw * image.height) / image.width, h = sh + bezel * 2;
  const outer = w * (phone ? 0.158 : slab ? 0.105 : 0.045), inner = outer - bezel;
  ctx.save(); ctx.translate(x + w / 2, y); ctx.rotate(tilt); ctx.translate(-w / 2, 0);
  ctx.save(); ctx.shadowColor = 'rgba(8,3,10,.6)'; ctx.shadowBlur = w * 0.11; ctx.shadowOffsetY = w * 0.035; ctx.fillStyle = '#08070a'; rounded(ctx, 0, 0, w, h, outer); ctx.fill(); ctx.restore();
  ctx.fillStyle = '#2c2830';
  if (slab) for (const [by, bh] of [[0.17, 0.11], [0.31, 0.055]]) { rounded(ctx, 0.994 * w, by * h, w * 0.012, bh * h, w * 0.004); ctx.fill(); }
  if (phone) for (const [bx, by, bh] of [[-0.006, 0.165, 0.035], [-0.006, 0.225, 0.062], [-0.006, 0.3, 0.062], [0.994, 0.245, 0.1]]) { rounded(ctx, bx * w, by * h, w * 0.012, bh * h, w * 0.004); ctx.fill(); }
  const rim = ctx.createLinearGradient(0, 0, w, h); rim.addColorStop(0, '#8d8078'); rim.addColorStop(0.3, '#3b353a'); rim.addColorStop(0.7, '#4a4143'); rim.addColorStop(1, '#8a7a6c');
  ctx.fillStyle = rim; rounded(ctx, 0, 0, w, h, outer); ctx.fill();
  const t = w * 0.0055; ctx.fillStyle = '#060507'; rounded(ctx, t, t, w - 2 * t, h - 2 * t, outer - t); ctx.fill();
  ctx.save(); rounded(ctx, bezel, bezel, sw, sh, inner); ctx.clip(); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, bezel, bezel, sw, sh); ctx.restore();
  if (phone) { ctx.fillStyle = '#000'; rounded(ctx, w / 2 - sw * 0.142, bezel + sw * 0.032, sw * 0.284, sw * 0.084, sw * 0.042); ctx.fill(); }
  if (slab) { ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(w / 2, bezel + sw * 0.051, sw * 0.026, 0, 7); ctx.fill(); }
  ctx.restore();
  return h;
}

const DUO = (x, k, gap = 0.4) => [{ x: x - k * gap, size: k, lean: 0.03, hair: 'short' }, { x: x + k * gap, size: k * 0.92, lean: -0.07, hair: 'bun' }];

/** Seven screenshots on one continuous sky, dusk to dawn. */
function screenshots(ctx, { w, H, kind, shots, images }) {
  const W = w * shots.length, u = kind === 'ipad' ? w / 1700 : w / 1320, ipad = kind === 'ipad';
  const scene = createScene({
    W, H, u: u * 1.6, skies: shots.map((s) => s.sky), horizon: 0.8, hill: ipad ? 0.93 : 0.936,
    reels: [{ x: w * 0.5, y: H * (ipad ? 0.62 : H / w < 2 ? 0.6 : 0.47), r: w * (ipad ? 0.47 : 0.56) }, { x: w * (shots.length - 0.5), y: H * 0.6, r: w * 0.56 }],
    people: [1, 4, 6].flatMap((seam) => DUO(w * seam, w * (ipad ? 0.07 : 0.1), 0.62)), // one of each pair per panel
  });
  scene.draw(ctx, 0);
  shots.forEach((shot, i) => {
    const pw = w * (kind === 'android' ? 0.78 : 0.8);
    device(ctx, images[shot.screen], w * i + (w - pw) / 2, H * (ipad ? 0.205 : kind === 'tablet' ? 0.262 : 0.247), pw, kind);
  });
  scene.drawNear(ctx);
  shots.forEach((shot, i) => {
    const size = ipad ? w * 0.098 : w * 0.142;
    headline(ctx, ipad ? [shot.lines.join(' ')] : shot.lines, w * (i + 0.5), H * (ipad ? 0.072 : 0.052), size, w * 0.88);
  });
}

/** Text-free key art. `safe` is Apple's art safe area; the reel and the couple stay inside it. */
function keyart(W, H, safe, sky) {
  const cx = safe.x + safe.w / 2, bottom = safe.y + safe.h, k = safe.h * 0.24;
  const hill = (bottom - k * 0.02) / H, r = safe.h * 0.42;
  return createScene({
    W, H, u: safe.h / 620, skies: sky, horizon: Math.min(hill - 0.05, (bottom - k * 0.75) / H), hill,
    reels: [{ x: cx, y: safe.y + r + safe.h * 0.02, r }], people: DUO(cx, k),
  });
}

/** Search results: what the app is, in one glance. */
function search(W, H, safe) {
  const k = W / 3840, pw = 800 * k, px = safe.x + safe.w - pw - 120 * k;
  const scene = createScene({
    W, H, u: 1.7 * k, skies: ['rose', 'dusk', 'dawn'], horizon: 0.8, hill: 0.9,
    reels: [{ x: px + pw / 2 + 130 * k, y: safe.y + 520 * k, r: 590 * k }], people: DUO(safe.x + 520 * k, 250 * k),
  });
  return (ctx, screen, t = 0) => {
    scene.draw(ctx, t);
    device(ctx, screen, px, safe.y + 30 * k, pw, 'iphone');
    scene.drawNear(ctx, t);
    headline(ctx, ['Your movie', '& TV *diary*'], safe.x + 20 * k, safe.y + 230 * k, 290 * k, 1090 * k, 'left');
  };
}

/** Google Play feature graphic: headline and app side by side, focal point near the centre. */
function feature(W, H, screen) {
  const k = W / 3072, c = document.createElement('canvas'), ctx = c.getContext('2d'); c.width = W; c.height = H;
  const px = 1880 * k, pw = 660 * k;
  const scene = createScene({ W, H, u: 1.9 * k, skies: ['rose', 'dusk', 'dawn'], horizon: 0.8, hill: 0.9,
    reels: [{ x: px + pw / 2 + 130 * k, y: 640 * k, r: 520 * k }], people: DUO(1330 * k, 250 * k) });
  scene.draw(ctx, 0); device(ctx, screen, px, 200 * k, pw, 'android'); scene.drawNear(ctx);
  headline(ctx, ['Remember every', 'film you *watch*'], 320 * k, 340 * k, 262 * k, 1330 * k, 'left');
  return c;
}
