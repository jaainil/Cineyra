#!/usr/bin/env python3
"""Generate premium Play Store / App Store assets from raw app captures.

Inputs : store-assets/raw-captures/{phone,tablet}/*.png
         (produce them with scripts/capture-store-screenshots.mjs)
Outputs:
  store-assets/play/icon-512.png                    512x512
  store-assets/play/feature-graphic-1024x500.png    1024x500 (no alpha)
  store-assets/play/screenshots/*.png               1080x1920 raw captures
  store-assets/play/mockups/*.png                   1080x1920 phone-frame posters
  store-assets/apple/iphone/mockups/*.png           1320x2868 phone-frame posters
  store-assets/apple/iphone/screenshots/*.png       1320x2868 raw (padded)
  store-assets/apple/ipad/mockups/*.png             2048x2732 tablet-frame posters
  store-assets/apple/ipad/screenshots/*.png         2048x2732 raw captures

Run: python3 scripts/generate-store-assets.py
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "store-assets" / "raw-captures"
OUT = ROOT / "store-assets"

INK = (8, 8, 11)
INK_TOP = (24, 24, 32)
PANEL = (16, 16, 22)
CREAM = (246, 243, 234)
SECONDARY = (165, 162, 178)
GOLD = (233, 182, 76)
GOLD_BRIGHT = (255, 216, 122)

SERIF = ROOT / "node_modules/@expo-google-fonts/instrument-serif/400Regular/InstrumentSerif_400Regular.ttf"
SERIF_ITALIC = ROOT / "node_modules/@expo-google-fonts/instrument-serif/400Regular_Italic/InstrumentSerif_400Regular_Italic.ttf"
MANROPE = ROOT / "node_modules/@expo-google-fonts/manrope/400Regular/Manrope_400Regular.ttf"
MANROPE_XB = ROOT / "node_modules/@expo-google-fonts/manrope/800ExtraBold/Manrope_800ExtraBold.ttf"

# filename stem -> (eyebrow, headline segments, subhead)
SLIDES = {
    "01-home": ("PERSONALISED FOR YOU", [("Cinema that ", SERIF, CREAM), ("understands you.", SERIF_ITALIC, GOLD_BRIGHT)],
                "A feed built from your taste — trending films, hidden gems and what's on tonight."),
    "02-movie": ("EVERY FILM, ONE PAGE", [("Every film, ", SERIF, CREAM), ("beautifully told.", SERIF_ITALIC, GOLD_BRIGHT)],
                 "Backdrops, cast, streaming, box office and community verdicts — all in one place."),
    "03-discover": ("DISCOVER", [("Find your next ", SERIF, CREAM), ("obsession.", SERIF_ITALIC, GOLD_BRIGHT)],
                    "Search, shuffle and browse films and series, then save them to your watchlist."),
    "04-mood-match": ("MOOD MATCH", [("Not sure ", SERIF, CREAM), ("what to watch?", SERIF_ITALIC, GOLD_BRIGHT)],
                      "Pick a feeling, your time and who's watching. Cineyra does the rest."),
    "05-library": ("YOUR FILM DIARY", [("Your life, ", SERIF, CREAM), ("in frames.", SERIF_ITALIC, GOLD_BRIGHT)],
                   "Watched, watchlist, favourites and ratings — everything you keep, in one library."),
    "06-feed": ("THE REEL · COMMUNITY REVIEWS", [("Honest takes, ", SERIF, CREAM), ("real members.", SERIF_ITALIC, GOLD_BRIGHT)],
                "Reviews with verdicts — from Bakwaas to Perfection — written by people who stay for the credits."),
    "07-profile": ("TASTE DNA", [("The shape of ", SERIF, CREAM), ("your film brain.", SERIF_ITALIC, GOLD_BRIGHT)],
                   "A living profile of the genres, moods and directors you actually love."),
    "08-sign-in": ("WELCOME TO CINEYRA", [("Stay for ", SERIF, CREAM), ("the credits.", SERIF_ITALIC, GOLD_BRIGHT)],
                   "Create your free account and start your film diary in seconds."),
}


def font(path, size):
    return ImageFont.truetype(str(path), size)


def ink_gradient(size, top=INK_TOP, bottom=INK):
    w, h = size
    yy, xx = (lambda a: (a[0].astype('float32'), a[1].astype('float32')))(
        __import__('numpy').mgrid[0:h, 0:w])
    import numpy as np
    dx = (xx - 0.78 * w) / w
    dy = (yy - 0.05 * h) / h
    r = np.clip(np.sqrt(dx * dx + dy * dy) * 0.9, 0, 1)
    top_a = np.array(top, dtype=np.float32)
    bot_a = np.array(bottom, dtype=np.float32)
    img = top_a[None, None, :] * (1 - r[..., None]) + bot_a[None, None, :] * r[..., None]
    return Image.fromarray(img.clip(0, 255).astype('uint8'), 'RGB').convert('RGBA')


def glow(canvas, cx, cy, radius, color, peak=70):
    overlay = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    d.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=color + (peak,))
    overlay = overlay.filter(ImageFilter.GaussianBlur(radius * 0.55))
    canvas.alpha_composite(overlay)


def rounded_mask(size, radius):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], radius=radius, fill=255)
    return m


def fit_cover(img, target):
    """Resize+centre-crop img to target aspect (cover), aligned to the top."""
    tw, th = target
    scale = max(tw / img.width, th / img.height)
    resized = img.resize((math.ceil(img.width * scale), math.ceil(img.height * scale)), Image.LANCZOS)
    x = (resized.width - tw) // 2
    y = 0
    return resized.crop((x, y, x + tw, y + th))


def wrap_segments(draw, segments, max_width, start_size):
    """Greedy word-wrap over mixed-style segments. Returns [(seg, x_offset)] lines."""
    # flatten to words keeping style
    words = []
    for text, fpath, color in segments:
        for i, w in enumerate(text.split(' ')):
            if w == '' and i == 0:
                continue
            words.append((w, fpath, color))
    lines, cur, cur_w = [], [], 0
    fonts = {}
    def w_of(word, fpath):
        if fpath not in fonts:
            fonts[fpath] = font(fpath, start_size)
        bbox = draw.textbbox((0, 0), word + ' ', font=fonts[fpath])
        return bbox[2] - bbox[0]
    for word, fpath, color in words:
        ww = w_of(word, fpath)
        if cur and cur_w + ww > max_width:
            lines.append(cur)
            cur, cur_w = [], 0
        cur.append((word, fpath, color))
        cur_w += ww
    if cur:
        lines.append(cur)
    return lines, fonts


def draw_spaced(draw, xy, text, fnt, fill, spacing):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=fnt, fill=fill)
        x += draw.textbbox((0, 0), ch, font=fnt)[2] + spacing
    return x


def phone_frame(canvas, screen_img, box, island=True):
    """Draw a device frame at box=(x,y,w,h) with screen_img fitted inside."""
    x, y, w, h = box
    radius = int(w * 0.11)
    # shadow
    shadow = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle([x + w * 0.02, y + h * 0.03, x + w * 1.02, y + h * 1.03], radius=radius, fill=(0, 0, 0, 180))
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(int(w * 0.06))))
    d = ImageDraw.Draw(canvas)
    # bezel
    d.rounded_rectangle([x, y, x + w, y + h], radius=radius, fill=PANEL + (255,), outline=(58, 58, 68, 255), width=max(2, int(w * 0.008)))
    # screen
    inset = int(w * 0.035)
    sw, sh = w - 2 * inset, h - 2 * inset
    screen = fit_cover(screen_img.convert('RGBA'), (sw, sh))
    mask = rounded_mask((sw, sh), int(radius * 0.82))
    canvas.paste(screen, (int(x + inset), int(y + inset)), mask)
    if island and sh > sw:  # phone portrait: dynamic-island style pill
        iw, ih = int(sw * 0.30), int(sw * 0.075)
        ix, iy = int(x + inset + (sw - iw) / 2), int(y + inset + sh * 0.018)
        d.rounded_rectangle([ix, iy, ix + iw, iy + ih], radius=ih // 2, fill=(0, 0, 0, 255))


def poster(screen_img, size, eyebrow, segments, subhead, island=False):
    w, h = size
    canvas = ink_gradient(size)
    glow(canvas, int(w * 0.85), int(h * 0.04), int(w * 0.55), (185, 138, 46), peak=46)
    glow(canvas, int(w * 0.08), int(h * 0.95), int(w * 0.5), (233, 182, 76), peak=26)
    d = ImageDraw.Draw(canvas)
    u = w / 1080  # scale unit (Play width = 1.0)
    margin = int(w * 0.085)

    # eyebrow
    ef = font(MANROPE_XB, int(30 * u))
    draw_spaced(d, (margin, int(h * 0.055)), eyebrow, ef, GOLD, int(10 * u))

    # headline (wrapped mixed-style segments)
    hs = int(84 * u)
    lines, fonts = wrap_segments(d, segments, w - 2 * margin, hs)
    y = int(h * 0.045 + 52 * u)
    for line in lines[:3]:
        x = margin
        for word, fpath, color in line:
            fnt = fonts[fpath]
            d.text((x, y), word + ' ', font=fnt, fill=color + (255,))
            x += d.textbbox((0, 0), word + ' ', font=fnt)[2]
        y += int(hs * 1.22)

    # subhead
    sf = font(MANROPE, int(36 * u))
    words, cur, cur_w = [], [], 0
    for word in subhead.split(' '):
        ww = d.textbbox((0, 0), word + ' ', font=sf)[2]
        if cur and cur_w + ww > w - 2 * margin:
            words.append(cur); cur, cur_w = [], 0
        cur.append(word); cur_w += ww
    if cur:
        words.append(cur)
    for line in words[:3]:
        d.text((margin, y + int(6 * u)), ' '.join(line), font=sf, fill=SECONDARY + (255,))
        y += int(36 * u * 1.45)

    # gold rule
    rule_y = y + int(18 * u)
    d.rounded_rectangle([margin, rule_y, margin + int(84 * u), rule_y + int(6 * u)], radius=int(3 * u), fill=GOLD + (255,))

    # device frame: from below the copy to near the bottom edge
    frame_top = rule_y + int(44 * u)
    frame_bottom = h - int(h * 0.035)
    frame_h = frame_bottom - frame_top
    aspect = screen_img.width / screen_img.height
    frame_w = min(w - 2 * margin, int(frame_h * aspect))
    frame_h = int(frame_w / aspect)
    frame_x = (w - frame_w) // 2
    phone_frame(canvas, screen_img, (frame_x, frame_top, frame_w, frame_h), island=island)
    return canvas.convert('RGB')


def feature_graphic(home_img):
    w, h = 1024, 500
    canvas = ink_gradient((w, h))
    glow(canvas, int(w * 0.92), int(h * 0.1), int(w * 0.4), (185, 138, 46), peak=52)
    d = ImageDraw.Draw(canvas)
    # phone on the right
    fw, fh = int(h * 0.52), int(h * 0.94)
    phone_frame(canvas, home_img, (w - fw - int(w * 0.055), int(h * 0.03), fw, fh), island=False)
    # wordmark + headline
    mark = Image.open(ROOT / 'assets/images/icon.png').convert('RGBA').resize((118, 118), Image.LANCZOS)
    canvas.paste(mark, (52, 40), rounded_mask((118, 118), 30))
    d = ImageDraw.Draw(canvas)
    wf = font(MANROPE_XB, 44)
    draw_spaced(d, (190, 78), 'CINEYRA', wf, CREAM, 12)
    hf = font(SERIF, 76)
    d.text((56, 168), 'Cinema that', font=hf, fill=CREAM + (255,))
    hf2 = font(SERIF_ITALIC, 76)
    d.text((56, 246), 'understands you.', font=hf2, fill=GOLD_BRIGHT + (255,))
    sf = font(MANROPE, 27)
    d.text((56, 352), 'Track · Rate · Review · Discover your next film', font=sf, fill=SECONDARY + (255,))
    d.rounded_rectangle([56, 408, 56 + 76, 408 + 6], radius=3, fill=GOLD + (255,))
    return canvas.convert('RGB')


def main():
    phone_raw = RAW / 'phone'
    tablet_raw = RAW / 'tablet'
    captures = {p.stem: Image.open(p) for p in sorted(phone_raw.glob('*.png'))}
    if not captures:
        raise SystemExit('No raw captures found — run scripts/capture-store-screenshots.mjs first')

    # Play icon + feature graphic
    play = OUT / 'play'; (play / 'screenshots').mkdir(parents=True, exist_ok=True); (play / 'mockups').mkdir(parents=True, exist_ok=True)
    Image.open(ROOT / 'assets/images/icon.png').convert('RGBA').resize((512, 512), Image.LANCZOS).save(play / 'icon-512.png')
    feature_graphic(captures['01-home']).save(play / 'feature-graphic-1024x500.png')
    print('play icon + feature graphic done')

    # Play: raw + mockups (1080x1920)
    for stem, img in captures.items():
        img.convert('RGB').save(play / 'screenshots' / f'{stem}.png')
        if stem in SLIDES:
            eyebrow, segments, sub = SLIDES[stem]
            poster(img, (1080, 1920), eyebrow, segments, sub).save(play / 'mockups' / f'{stem}.png')
    print('play screenshots + mockups done')

    # Apple iPhone (1320x2868): mockups + padded raw copies
    ai = OUT / 'apple/iphone'; (ai / 'mockups').mkdir(parents=True, exist_ok=True); (ai / 'screenshots').mkdir(parents=True, exist_ok=True)
    for stem, img in captures.items():
        if stem in SLIDES:
            eyebrow, segments, sub = SLIDES[stem]
            poster(img, (1320, 2868), eyebrow, segments, sub, island=True).save(ai / 'mockups' / f'{stem}.png')
        canvas = ink_gradient((1320, 2868))
        fitted = fit_cover(img.convert('RGBA'), (1320, 2868))
        # centre the 9:16 capture on the taller canvas with ink above/below
        canvas.paste(img.convert('RGBA').resize((1320, 2347), Image.LANCZOS), (0, (2868 - 2347) // 2))
        canvas.convert('RGB').save(ai / 'screenshots' / f'{stem}.png')
    print('apple iphone done')

    # Apple iPad (2048x2732): mockups from tablet captures + raw copies
    ap = OUT / 'apple/ipad'; (ap / 'mockups').mkdir(parents=True, exist_ok=True); (ap / 'screenshots').mkdir(parents=True, exist_ok=True)
    if tablet_raw.exists():
        for p in sorted(tablet_raw.glob('*.png')):
            img = Image.open(p)
            img.convert('RGB').save(ap / 'screenshots' / p.name)
            if p.stem in SLIDES:
                eyebrow, segments, sub = SLIDES[p.stem]
                poster(img, (2048, 2732), eyebrow, segments, sub).save(ap / 'mockups' / p.name)
        print('apple ipad done')
    else:
        print('no tablet captures — skipping ipad')


if __name__ == '__main__':
    main()
