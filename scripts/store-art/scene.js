// The Cineyra key art: the reel from the app icon rising as a sun over a hill.
// One canvas painter for every still and video. draw(t) loops cleanly for t in 0..1.
const SKIES = { //   zenith     upper      lower      horizon    ridge      hill
  dusk:   ['#2b0f14', '#7a2b22', '#d8703a', '#ffc979', '#7d3428', '#2a1216'],
  rose:   ['#260f2b', '#6b2350', '#c4506a', '#ffab86', '#6d2a4e', '#21101f'],
  indigo: ['#0d1033', '#28307a', '#5f5bb4', '#d39ac9', '#343070', '#110f2a'],
  teal:   ['#04191f', '#0c4450', '#2b8a86', '#b4e3c4', '#145058', '#071c22'],
  blue:   ['#081230', '#173a80', '#3f7cc0', '#b6dcf4', '#1d4480', '#0a1630'],
  violet: ['#1a0d33', '#4f2a80', '#a2559f', '#ffb3a4', '#582c70', '#190e28'],
  dawn:   ['#30131a', '#94402f', '#ea8d4a', '#ffe09a', '#8c4030', '#2b1417'],
};
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
const smooth = (t) => t * t * (3 - 2 * t);
function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

/**
 * skies: palette names spread left to right. u: design unit in px. horizon: fraction of height.
 * reels: [{x, y, r}] in px. people: [{x, size}] in px, stood on the front hill. hill: front hill crest (fraction).
 */
function createScene({ W, H, u, skies, horizon, hill, reels = [], people = [], stars = 1, seed = 7 }) {
  const sheet = (w = W, h = H) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
  const tones = skies.map((name) => SKIES[name].map(hex));
  const tone = (x, i) => {
    if (tones.length === 1) return tones[0][i];
    const p = Math.max(0, Math.min(tones.length - 1, (x / W) * tones.length - 0.5)), k = Math.min(tones.length - 2, Math.floor(p));
    return mix(tones[k][i], tones[k + 1][i], smooth(p - k));
  };

  const [sky, s] = sheet();
  const band = Math.max(2, Math.round(W / 1600));
  for (let x = 0; x < W; x += band) {
    const g = s.createLinearGradient(0, 0, 0, H * horizon);
    [[0, 0], [0.34, 1], [0.76, 2], [1, 3]].forEach(([stop, i]) => g.addColorStop(stop, css(tone(x, i))));
    s.fillStyle = g; s.fillRect(x, 0, band, H);
  }

  const crest = (base, amp, k, phase) => (x) => {
    const q = x / u;
    return H * base - amp * u * (0.55 * Math.sin(q * k + phase) + 0.3 * Math.sin(q * k * 2.3 + phase * 2.1) + 0.15 * Math.sin(q * k * 4.7 + phase * 3.7));
  };
  const front = crest(hill, 30, 0.0021, 1.1);
  const [land, l] = sheet();
  const ridge = (at, colour, fade) => {
    const g = l.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i <= 24; i++) g.addColorStop(i / 24, css(colour((i / 24) * W)));
    l.beginPath(); l.moveTo(0, H);
    for (let x = 0; x <= W; x += 3) l.lineTo(x, at(x));
    l.lineTo(W, H); l.closePath(); l.fillStyle = g; l.fill();
    if (fade) { // mist gathering at the foot of each ridge
      l.save(); l.clip();
      const m = l.createLinearGradient(0, H * fade[0], 0, H * fade[1]);
      m.addColorStop(0, css(tone(W / 2, 3), 0)); m.addColorStop(1, css(tone(W / 2, 3), 0.3));
      l.fillStyle = m; l.fillRect(0, 0, W, H); l.restore();
    }
  };
  ridge(crest(horizon - 0.02, 62, 0.0034, 0.4), (x) => mix(tone(x, 4), tone(x, 2), 0.42), [horizon - 0.05, horizon + 0.1]);
  ridge(crest(horizon + (hill - horizon) * 0.42, 52, 0.0027, 2.6), (x) => tone(x, 4), [horizon, hill + 0.03]);
  // The hill the audience sits on, then darker banks of grass falling away below it.
  const [near, n] = sheet();
  const depth = 1 - hill, banks = depth > 0.12 ? [0, 0.2, 0.46, 0.74] : [0];
  banks.forEach((drop, b) => {
    const at = b ? crest(hill + depth * drop, 26 + b * 16, 0.0019 + b * 0.0004, 0.6 + b * 1.9) : front;
    const colour = (x) => (banks.length > 1 ? mix(mix(tone(x, 5), tone(x, 4), 0.34 - b * 0.12), [4, 2, 8], b * 0.17) : tone(x, 5));
    const g = n.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i <= 24; i++) g.addColorStop(i / 24, css(colour((i / 24) * W)));
    const r = rng(seed + 3 + b), k = 1 + b * 0.75;
    n.lineCap = 'round';
    for (let x = 0; x < W; x += u * 5 * k) {
      const px = x + r() * u * 5 * k, h = u * k * (5 + r() * 13), lean = (r() - 0.4) * h * 0.8;
      n.strokeStyle = css(colour(px)); n.lineWidth = u * 1.7 * k;
      n.beginPath(); n.moveTo(px, at(px) + u * 3); n.quadraticCurveTo(px, at(px) - h * 0.5, px + lean, at(px) - h); n.stroke();
    }
    if (!b) for (const p of people) person(n, p.x, front(p.x) + p.size * 0.07, p.size, css(mix(tone(p.x, 5), [4, 2, 8], 0.25)), p);
    n.beginPath(); n.moveTo(0, H);
    for (let x = 0; x <= W; x += 2) n.lineTo(x, at(x));
    n.lineTo(W, H); n.closePath(); n.fillStyle = g; n.fill();
    if (!b) {
      for (const d of banks.length > 1 ? reels : []) { // light spilling over the crest
        const y = at(d.x), spill = n.createRadialGradient(d.x, y, 0, d.x, y, d.r * 1.9);
        spill.addColorStop(0, css(tone(d.x, 3), 0.3)); spill.addColorStop(1, css(tone(d.x, 3), 0));
        n.save(); n.clip(); n.fillStyle = spill; n.fillRect(0, y - d.r, W, d.r * 3); n.restore();
      }
    }
  });

  // Someone sitting on the grass, seen from behind.
  function person(c, x, y, k, colour, { lean = 0, hair = 'short' }) {
    c.save(); c.translate(x, y); c.rotate(lean); c.scale(k, k); c.fillStyle = colour;
    c.beginPath(); c.moveTo(-0.46, 0.06); // hips, back, shoulders
    c.bezierCurveTo(-0.44, -0.12, -0.27, -0.14, -0.29, -0.36);
    c.bezierCurveTo(-0.31, -0.56, -0.2, -0.61, -0.07, -0.64); c.lineTo(-0.065, -0.74); c.lineTo(0.065, -0.74); c.lineTo(0.07, -0.64);
    c.bezierCurveTo(0.2, -0.61, 0.31, -0.56, 0.29, -0.36);
    c.bezierCurveTo(0.27, -0.14, 0.44, -0.12, 0.46, 0.06); c.closePath(); c.fill();
    c.beginPath(); c.ellipse(0, -0.84, 0.135, 0.16, 0, 0, 7); c.fill();
    if (hair === 'bun') { c.beginPath(); c.arc(0.02, -1.03, 0.075, 0, 7); c.fill(); }
    if (hair === 'long') { c.beginPath(); c.moveTo(-0.15, -0.88); c.bezierCurveTo(-0.21, -0.6, -0.17, -0.5, -0.12, -0.46); c.lineTo(0.12, -0.46); c.bezierCurveTo(0.17, -0.5, 0.21, -0.6, 0.15, -0.88); c.fill(); }
    c.restore();
  }

  const discs = reels.map(({ x, y, r }) => ({ x, y, r, sheet: sheet(Math.ceil(r * 2 + 4), Math.ceil(r * 2 + 4)) }));
  function reel({ x, y, r, sheet: [canvas, c] }, angle, breath) {
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    const halo = ctx.createRadialGradient(x, y, r * 0.55, x, y, r * 2.7), glow = tone(x, 3);
    halo.addColorStop(0, css(glow, 0.62 * breath)); halo.addColorStop(0.32, css(glow, 0.26 * breath)); halo.addColorStop(1, css(glow, 0));
    ctx.fillStyle = halo; ctx.fillRect(x - r * 2.7, y - r * 2.7, r * 5.4, r * 5.4); ctx.restore();
    const m = r + 2;
    c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, canvas.width, canvas.height);
    const face = c.createLinearGradient(m - r * 0.5, m - r, m + r * 0.5, m + r);
    face.addColorStop(0, '#fff4d2'); face.addColorStop(0.5, '#fbd48a'); face.addColorStop(1, '#eda755');
    c.fillStyle = face; c.beginPath(); c.arc(m, m, r, 0, 7); c.fill();
    c.strokeStyle = 'rgba(160,84,30,.3)'; c.lineWidth = r * 0.012; c.beginPath(); c.arc(m, m, r * 0.915, 0, 7); c.stroke();
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 6; i++) {
      const a = angle + (i * Math.PI) / 3 - Math.PI / 2;
      c.beginPath(); c.arc(m + Math.cos(a) * r * 0.57, m + Math.sin(a) * r * 0.57, r * 0.215, 0, 7); c.fill();
    }
    c.beginPath(); c.arc(m, m, r * 0.085, 0, 7); c.fill();
    ctx.drawImage(canvas, x - m, y - m);
  }

  const r = rng(seed);
  const points = Array.from({ length: Math.round(stars * (W * H) / (u * u) / 9000) }, () => ({
    x: r() * W, y: r() ** 1.5 * H * horizon * 0.72, s: u * (0.7 + r() ** 3 * 2.4), phase: r(), beat: 1 + Math.floor(r() * 3), a: 0.25 + r() * 0.6,
  }));
  const clouds = Array.from({ length: Math.max(4, Math.round(W / (u * 260))) }, (_, i) => ({
    x: r() * W, y: H * horizon * (0.62 + r() * 0.3), w: u * (170 + r() * 330), h: u * (5 + r() * 9), a: 0.16 + r() * 0.22, sway: u * (14 + r() * 26), phase: r(), i,
  }));
  const flies = depth > 0.12 ? Array.from({ length: Math.round(W / (u * 62)) }, () => ({
    x: r() * W, y: H * (hill + depth * (0.06 + r() * 0.8)), s: u * (1.6 + r() * 2.4), phase: r() * 6.28, beat: 1 + Math.floor(r() * 3), sway: u * (8 + r() * 22),
  })) : [];
  const [grain, g] = sheet(512, 512);
  { const d = g.createImageData(512, 512), q = rng(99);
    for (let i = 0; i < d.data.length; i += 4) { const v = q() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0); }

  let ctx;
  return {
    front,
    draw(target, t = 0) {
      ctx = target;
      const turn = 2 * Math.PI * t;
      ctx.drawImage(sky, 0, 0);
      for (const p of points) {
        ctx.fillStyle = `rgba(255,246,226,${p.a * (0.72 + 0.28 * Math.sin(turn * p.beat + p.phase * 6.28))})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, 7); ctx.fill();
      }
      for (const d of discs) reel(d, (Math.PI / 3) * t, 1 + 0.07 * Math.sin(turn));
      for (const c of clouds) {
        const x = c.x + c.sway * Math.sin(turn + c.phase * 6.28), gr = ctx.createLinearGradient(x - c.w, 0, x + c.w, 0), k = tone(c.x, 3);
        gr.addColorStop(0, css(k, 0)); gr.addColorStop(0.5, css(k, c.a)); gr.addColorStop(1, css(k, 0));
        ctx.fillStyle = gr;
        for (const [dy, w] of [[0, 1], [c.h * 1.1, 0.6]]) { ctx.beginPath(); ctx.ellipse(x + dy * 3, c.y + dy, c.w * w, c.h * 0.6, 0, 0, 7); ctx.fill(); }
      }
      ctx.drawImage(land, 0, 0);
    },
    /** The dark hill in front, painted after any phones. */
    drawNear(target, t = 0) {
      target.drawImage(near, 0, 0);
      for (const f of flies) {
        const a = 2 * Math.PI * t * f.beat + f.phase, x = f.x + f.sway * Math.sin(2 * Math.PI * t + f.phase), y = f.y - f.sway * 0.6 * Math.cos(2 * Math.PI * t + f.phase);
        const glow = target.createRadialGradient(x, y, 0, x, y, f.s * 5), k = Math.max(0, 0.35 + 0.6 * Math.sin(a));
        glow.addColorStop(0, `rgba(255,232,170,${k})`); glow.addColorStop(0.2, `rgba(255,208,120,${k * 0.5})`); glow.addColorStop(1, 'rgba(255,200,110,0)');
        target.fillStyle = glow; target.fillRect(x - f.s * 5, y - f.s * 5, f.s * 10, f.s * 10);
      }
      target.save(); target.globalAlpha = 0.045; target.globalCompositeOperation = 'overlay';
      target.fillStyle = target.createPattern(grain, 'repeat'); target.fillRect(0, 0, W, H); target.restore();
    },
  };
}
