#!/usr/bin/env python3
"""Cineyra store screenshots — one panoramic 7-slot canvas, sliced per store.

Design system: ink #0C0C0D, cream #FAF3E9, gold #EBC789, gold bright #F5D9A6.
One continuous "Unspooled Reel" ribbon crosses all seven slots; phones alternate
angles; every slot carries one headline, 2-3 proof widgets and 1-2 3D props.

Outputs
  store-assets/apple/iphone/mockups/01..07-*.png        1320x2868
  store-assets/apple/iphone/panorama-9240x2868.png      master canvas
  store-assets/play/mockups/01..07-*.png                1080x1920
  store-assets/play/panorama-7560x1920.png              master canvas
  store-assets/preview/iphone-contact-sheet.png
  store-assets/preview/play-contact-sheet.png

No numpy, no network, no raw captures required. All art is original vector-style
Pillow drawing; film titles and people are fictional.
"""
from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "store-assets"

INK = (12, 12, 13)
INK_2 = (19, 18, 20)
PANEL = (24, 23, 25)
PANEL_2 = (35, 33, 36)
CREAM = (250, 243, 233)
MUTED = (194, 185, 174)
FAINT = (164, 155, 146)
GOLD = (235, 199, 137)
GOLD_BRIGHT = (245, 217, 166)
GOLD_DEEP = (175, 141, 83)
CRIMSON = (182, 72, 60)
GREEN = (154, 201, 137)

FONT_DIR = ROOT / "node_modules/@expo-google-fonts"
SERIF = FONT_DIR / "instrument-serif/400Regular/InstrumentSerif_400Regular.ttf"
SERIF_IT = FONT_DIR / "instrument-serif/400Regular_Italic/InstrumentSerif_400Regular_Italic.ttf"
MANROPE = FONT_DIR / "manrope/400Regular/Manrope_400Regular.ttf"
MANROPE_MED = FONT_DIR / "manrope/500Medium/Manrope_500Medium.ttf"
MANROPE_SEMI = FONT_DIR / "manrope/600SemiBold/Manrope_600SemiBold.ttf"
MANROPE_BOLD = FONT_DIR / "manrope/700Bold/Manrope_700Bold.ttf"
MANROPE_XB = FONT_DIR / "manrope/800ExtraBold/Manrope_800ExtraBold.ttf"

_fonts: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}


def font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    key = (str(path), size)
    if key not in _fonts:
        _fonts[key] = ImageFont.truetype(str(path), size)
    return _fonts[key]


def serif(size: int) -> ImageFont.FreeTypeFont:
    return font(SERIF, size)


def serif_it(size: int) -> ImageFont.FreeTypeFont:
    return font(SERIF_IT, size)


def sans(size: int, weight: str = "semi") -> ImageFont.FreeTypeFont:
    return font({"reg": MANROPE, "med": MANROPE_MED, "semi": MANROPE_SEMI,
                 "bold": MANROPE_BOLD, "xb": MANROPE_XB}[weight], size)


def rgba(color: tuple[int, int, int], alpha: int = 255) -> tuple[int, int, int, int]:
    return color + (alpha,)


def mix(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def linear_gradient(w: int, h: int, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    strip = Image.new("RGB", (1, max(1, h)))
    px = strip.load()
    for y in range(strip.height):
        px[0, y] = mix(top, bottom, y / max(1, strip.height - 1))
    return strip.resize((w, h), Image.Resampling.BILINEAR)


def radial_tile(d: int, color: tuple[int, int, int], peak: int) -> Image.Image:
    g = Image.radial_gradient("L").resize((d, d), Image.Resampling.BILINEAR)
    g = Image.eval(g, lambda v: int(max(0.0, 1.0 - v / 255.0) ** 2.1 * peak))
    tile = Image.new("RGBA", (d, d), rgba(color, 0))
    tile.putalpha(g)
    return tile


def add_glow(canvas: Image.Image, cx: int, cy: int, d: int, color: tuple[int, int, int], peak: int) -> None:
    tile = radial_tile(d, color, peak)
    x, y = int(cx - d / 2), int(cy - d / 2)
    x0, y0 = max(0, x), max(0, y)
    x1, y1 = min(canvas.width, x + d), min(canvas.height, y + d)
    if x1 <= x0 or y1 <= y0:
        return
    canvas.alpha_composite(tile.crop((x0 - x, y0 - y, x1 - x, y1 - y)), (x0, y0))


def shadowed(img: Image.Image, blur: int = 22, alpha: int = 130, offset: tuple[int, int] = (10, 22)) -> Image.Image:
    pad = blur * 2 + max(abs(offset[0]), abs(offset[1])) + 8
    out = Image.new("RGBA", (img.width + pad * 2, img.height + pad * 2), (0, 0, 0, 0))
    mask = img.getchannel("A")
    shadow = Image.new("RGBA", img.size, (0, 0, 0, alpha))
    shadow.putalpha(mask.point(lambda v: int(v * alpha / 255)))
    out.alpha_composite(shadow, (pad - offset[0], pad - offset[1]))
    chunk = shadow.filter(ImageFilter.GaussianBlur(blur))
    out.alpha_composite(chunk, (pad - offset[0], pad - offset[1]))
    out.alpha_composite(img, (pad, pad))
    return out


def place(master: Image.Image, img: Image.Image, cx: int, cy: int, angle: float = 0.0,
          shadow: bool = False, shadow_alpha: int = 130) -> None:
    if angle:
        img = img.rotate(-angle, expand=True, resample=Image.Resampling.BICUBIC)
    if shadow:
        mask = img.getchannel("A").point(lambda v: int(v * shadow_alpha / 255))
        sh = Image.new("RGBA", img.size, (0, 0, 0, 255))
        sh.putalpha(mask)
        sh = sh.filter(ImageFilter.GaussianBlur(max(8, img.width // 60)))
        master.alpha_composite(sh, (int(cx - img.width / 2) + 10, int(cy - img.height / 2) + 28))
    master.alpha_composite(img, (int(cx - img.width / 2), int(cy - img.height / 2)))


# ---------------------------------------------------------------------------
# Props — matte gold / ink 3D-style objects, all original drawing
# ---------------------------------------------------------------------------

def _base(size: int) -> tuple[Image.Image, ImageDraw.ImageDraw, float]:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img), size / 400.0


def prop_reel(size: int) -> Image.Image:
    img, d, u = _base(size)
    c = 200 * u
    r = 150 * u
    d.ellipse([c - r + 10 * u, c - r + 18 * u, c + r + 10 * u, c + r + 18 * u], fill=(0, 0, 0, 90))
    d.ellipse([c - r, c - r, c + r, c + r], fill=rgba(GOLD_DEEP))
    d.ellipse([c - r + 8 * u, c - r + 8 * u, c + r - 8 * u, c + r - 8 * u], fill=rgba(PANEL_2))
    d.ellipse([c - r + 20 * u, c - r + 20 * u, c + r - 20 * u, c + r - 20 * u], outline=rgba(GOLD), width=int(9 * u))
    for i in range(6):
        a = math.tau * i / 6
        hx, hy = c + math.cos(a) * 88 * u, c + math.sin(a) * 88 * u
        hr = 26 * u
        d.ellipse([hx - hr, hy - hr, hx + hr, hy + hr], fill=rgba(INK), outline=rgba(GOLD_DEEP), width=int(4 * u))
    d.ellipse([c - 31 * u, c - 31 * u, c + 31 * u, c + 31 * u], fill=rgba(GOLD))
    d.arc([c - r + 12 * u, c - r + 12 * u, c + r - 12 * u, c + r - 12 * u], 196, 300, fill=(255, 248, 226, 150), width=int(7 * u))
    return img


def prop_clapper(size: int) -> Image.Image:
    img, d, u = _base(size)
    d.rounded_rectangle([52 * u, 150 * u, 348 * u, 330 * u], radius=26 * u, fill=rgba((28, 25, 22)))
    d.rounded_rectangle([52 * u, 150 * u, 348 * u, 330 * u], radius=26 * u, outline=rgba(GOLD_DEEP), width=int(5 * u))
    d.polygon([(52 * u, 150 * u), (348 * u, 108 * u), (348 * u, 158 * u), (52 * u, 200 * u)], fill=rgba(GOLD))
    for i, x in enumerate((80, 168, 256)):
        d.polygon([(x * u, 192 * u - i * 9 * u), ((x + 46) * u, 182 * u - i * 9 * u),
                   ((x + 34) * u, 146 * u - i * 9 * u), ((x - 12) * u, 156 * u - i * 9 * u)], fill=rgba(INK))
    d.line([(78 * u, 252 * u), (300 * u, 252 * u)], fill=rgba(CREAM, 80), width=int(5 * u))
    return img


def prop_pen(size: int) -> Image.Image:
    img, d, u = _base(size)
    pts = [(90 * u, 320 * u), (150 * u, 360 * u), (340 * u, 92 * u), (300 * u, 58 * u)]
    d.polygon(pts, fill=rgba(GOLD))
    d.polygon([(90 * u, 320 * u), (150 * u, 360 * u), (132 * u, 380 * u)], fill=rgba(INK))
    d.polygon([(300 * u, 58 * u), (340 * u, 92 * u), (318 * u, 110 * u), (282 * u, 72 * u)], fill=rgba(GOLD_BRIGHT))
    d.line([(142 * u, 318 * u), (310 * u, 90 * u)], fill=rgba((255, 250, 232), 140), width=int(6 * u))
    return img


def prop_ticket(size: int) -> Image.Image:
    img, d, u = _base(size)
    d.rounded_rectangle([46 * u, 110 * u, 354 * u, 300 * u], radius=22 * u, fill=rgba((239, 226, 201)))
    d.rounded_rectangle([46 * u, 110 * u, 354 * u, 300 * u], radius=22 * u, outline=rgba(GOLD_DEEP), width=int(5 * u))
    for yy in (170, 230):
        d.ellipse([36 * u, yy * u, 60 * u, (yy + 24) * u], fill=(0, 0, 0, 0))
        d.ellipse([340 * u, yy * u, 364 * u, (yy + 24) * u], fill=(0, 0, 0, 0))
    d.line([(250 * u, 124 * u), (250 * u, 286 * u)], fill=rgba(GOLD_DEEP, 120), width=int(4 * u))
    d.text((80 * u, 158 * u), "ADMIT", font=sans(int(34 * u), "xb"), fill=rgba(INK))
    d.text((80 * u, 205 * u), "ONE", font=sans(int(34 * u), "xb"), fill=rgba(INK))
    d.text((272 * u, 168 * u), "C", font=serif(int(82 * u)), fill=rgba(GOLD_DEEP))
    return img


def prop_popcorn(size: int) -> Image.Image:
    img, d, u = _base(size)
    for i in range(9):
        x = (90 + (i % 5) * 50) * u
        y = (100 - (i % 3) * 18) * u
        r = 26 * u
        d.ellipse([x - r, y - r, x + r, y + r], fill=rgba((247, 232, 198)), outline=rgba(GOLD_DEEP, 120), width=int(3 * u))
    d.polygon([(88 * u, 140 * u), (318 * u, 140 * u), (292 * u, 352 * u), (114 * u, 352 * u)], fill=rgba(CREAM))
    for i, x in enumerate((120, 185, 250)):
        d.polygon([(x * u, 140 * u), ((x + 32) * u, 140 * u), ((x + 18) * u, 352 * u), ((x - 14) * u, 352 * u)], fill=rgba(GOLD))
    d.polygon([(88 * u, 140 * u), (318 * u, 140 * u), (306 * u, 182 * u), (100 * u, 182 * u)], fill=rgba(GOLD_BRIGHT))
    return img


def prop_remote(size: int) -> Image.Image:
    img, d, u = _base(size)
    d.rounded_rectangle([132 * u, 44 * u, 280 * u, 368 * u], radius=48 * u, fill=rgba(PANEL_2))
    d.rounded_rectangle([132 * u, 44 * u, 280 * u, 368 * u], radius=48 * u, outline=rgba(GOLD_DEEP), width=int(5 * u))
    d.ellipse([184 * u, 74 * u, 228 * u, 118 * u], fill=rgba(CRIMSON))
    for yy in (156, 216, 276):
        d.rounded_rectangle([166 * u, yy * u, 218 * u, (yy + 36) * u], radius=18 * u, fill=rgba(GOLD))
        d.rounded_rectangle([230 * u, yy * u, 260 * u, (yy + 36) * u], radius=18 * u, fill=rgba(GOLD_DEEP))
    return img


def prop_calendar(size: int) -> Image.Image:
    img, d, u = _base(size)
    d.rounded_rectangle([56 * u, 70 * u, 344 * u, 340 * u], radius=28 * u, fill=rgba(CREAM))
    d.rounded_rectangle([56 * u, 70 * u, 344 * u, 142 * u], radius=28 * u, fill=rgba(GOLD))
    d.rectangle([56 * u, 120 * u, 344 * u, 142 * u], fill=rgba(GOLD))
    for x in (110, 200, 290):
        d.rounded_rectangle([x * u - 10 * u, 44 * u, x * u + 10 * u, 100 * u], radius=10 * u, fill=rgba(GOLD_DEEP))
    d.text((86 * u, 190 * u), "23", font=serif(int(116 * u)), fill=rgba(INK))
    d.text((232 * u, 220 * u), "DEC", font=sans(int(32 * u), "xb"), fill=rgba(GOLD_DEEP))
    d.line([(86 * u, 300 * u), (310 * u, 300 * u)], fill=rgba(INK, 40), width=int(4 * u))
    return img


def prop_helix(size: int) -> Image.Image:
    img, d, u = _base(size)
    for dx in (0, 46 * u):
        pts = []
        for i in range(41):
            t = i / 40
            x = 150 * u + dx + math.sin(t * math.tau * 1.6) * 74 * u
            y = 40 * u + t * 320 * u
            pts.append((x, y))
        d.line(pts, fill=rgba(GOLD), width=int(14 * u), joint="curve")
        d.line([(x + 4 * u, y) for x, y in pts], fill=rgba(GOLD_BRIGHT, 120), width=int(4 * u))
    for i in range(7):
        t = 0.08 + i * 0.12
        x1 = 150 * u + math.sin(t * math.tau * 1.6) * 74 * u
        x2 = 150 * u + 46 * u + math.sin(t * math.tau * 1.6) * 74 * u
        y = 40 * u + t * 320 * u
        d.line([(x1, y), (x2, y)], fill=rgba(GOLD_DEEP), width=int(7 * u))
    return img


def prop_megaphone(size: int) -> Image.Image:
    img, d, u = _base(size)
    d.polygon([(78 * u, 176 * u), (248 * u, 92 * u), (248 * u, 292 * u), (78 * u, 232 * u)], fill=rgba(GOLD))
    d.ellipse([42 * u, 156 * u, 108 * u, 252 * u], fill=rgba(GOLD_BRIGHT))
    d.ellipse([54 * u, 174 * u, 96 * u, 234 * u], fill=rgba(INK))
    d.rounded_rectangle([246 * u, 84 * u, 278 * u, 300 * u], radius=18 * u, fill=rgba(GOLD_DEEP))
    d.rounded_rectangle([114 * u, 238 * u, 154 * u, 348 * u], radius=16 * u, fill=rgba(INK))
    d.line([(92 * u, 196 * u), (238 * u, 128 * u)], fill=rgba((255, 248, 226), 120), width=int(6 * u))
    return img


def prop_quill(size: int) -> Image.Image:
    img, d, u = _base(size)
    d.polygon([(300 * u, 58 * u), (250 * u, 220 * u), (132 * u, 330 * u), (206 * u, 202 * u)], fill=rgba(CREAM))
    d.polygon([(300 * u, 58 * u), (206 * u, 202 * u), (132 * u, 330 * u), (180 * u, 250 * u)], fill=rgba(GOLD_BRIGHT))
    d.line([(286 * u, 80 * u), (146 * u, 316 * u)], fill=rgba(GOLD_DEEP), width=int(6 * u))
    d.polygon([(128 * u, 326 * u), (142 * u, 352 * u), (152 * u, 330 * u)], fill=rgba(INK))
    return img


def prop_laurel(size: int) -> Image.Image:
    img, d, u = _base(size)
    for side in (-1, 1):
        cx = 200 * u
        for i in range(8):
            t = i / 7
            a = math.radians(210 + side * 30 + t * 80)
            r = (86 + t * 62) * u
            x, y = cx + side * math.cos(a) * r * 0.85, 210 * u + math.sin(a) * r
            leaf = Image.new("RGBA", (int(74 * u), int(38 * u)), (0, 0, 0, 0))
            ld = ImageDraw.Draw(leaf)
            ld.ellipse([0, 0, leaf.width - 1, leaf.height - 1], fill=rgba(GOLD))
            leaf = leaf.rotate(math.degrees(a) + side * 28, expand=True, resample=Image.Resampling.BICUBIC)
            img.alpha_composite(leaf, (int(x - leaf.width / 2), int(y - leaf.height / 2)))
        d.arc([62 * u, 72 * u, 338 * u, 348 * u], 110 if side > 0 else 250, 250 if side > 0 else 30,
              fill=rgba(GOLD_DEEP), width=int(8 * u))
    return img


def prop_star(size: int) -> Image.Image:
    img, d, u = _base(size)
    c = 200 * u
    pts = []
    for i in range(16):
        a = -math.pi / 2 + i * math.pi / 8
        r = (96 if i % 4 == 0 else 26 if i % 2 == 0 else 48) * u
        pts.append((c + math.cos(a) * r, c + math.sin(a) * r))
    d.polygon(pts, fill=rgba(GOLD_BRIGHT))
    d.ellipse([c - 14 * u, c - 14 * u, c + 14 * u, c + 14 * u], fill=rgba((255, 251, 236)))
    return img


PROPS = {
    "reel": prop_reel,
    "clapper": prop_clapper,
    "pen": prop_pen,
    "ticket": prop_ticket,
    "popcorn": prop_popcorn,
    "remote": prop_remote,
    "calendar": prop_calendar,
    "helix": prop_helix,
    "megaphone": prop_megaphone,
    "quill": prop_quill,
    "laurel": prop_laurel,
    "star": prop_star,
}


# ---------------------------------------------------------------------------
# App-screen art (fictional titles; mirrors the real dark editorial UI)
# ---------------------------------------------------------------------------

def poster_art(w: int, h: int, palette: tuple[tuple[int, int, int], tuple[int, int, int]],
               title: str, title_size: int | None = None) -> Image.Image:
    img = linear_gradient(w, h, mix(palette[0], (255, 243, 222), 0.11),
                          mix(palette[1], (10, 10, 11), 0.16))
    d = ImageDraw.Draw(img, "RGBA")
    rnd = random.Random(sum(ord(c) for c in title) * 17)
    for i in range(4):
        y = rnd.randint(-h // 4, h)
        pts = [(-w // 4, y), (w + w // 4, y - rnd.randint(h // 6, h // 2)),
               (w + w // 4, y + h // 5), (-w // 4, y + h // 3)]
        d.polygon(pts, fill=rgba(mix(palette[1], (255, 255, 255), 0.30), rnd.randint(26, 54)))
    cx, cy, r = rnd.randint(w // 5, w * 4 // 5), rnd.randint(h // 6, h * 3 // 5), rnd.randint(w // 5, w // 2)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(0, 0, 0, 36))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=rgba(GOLD, 105), width=max(1, w // 80))
    # bottom scrim
    scrim = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(scrim)
    for i in range(h // 2):
        a = int(180 * (i / max(1, h // 2)) ** 1.4)
        sd.line([(0, h // 2 + i), (w, h // 2 + i)], fill=(0, 0, 0, a))
    img = Image.alpha_composite(img.convert("RGBA"), scrim).convert("RGB")
    d = ImageDraw.Draw(img, "RGBA")
    ts = title_size or max(16, int(w * 0.10))
    d.text((int(w * 0.08), int(h * 0.82)), title.upper(), font=sans(ts, "xb"), fill=rgba(CREAM, 235))
    return img


def _status(d: ImageDraw.ImageDraw, w: int, k: float) -> None:
    d.text((int(40 * k), int(18 * k)), "9:41", font=sans(int(22 * k), "bold"), fill=rgba(CREAM, 230))
    for i in range(3):
        d.ellipse([int((w - 100 + i * 22) * k), int(26 * k), int((w - 86 + i * 22) * k), int(40 * k)],
                  fill=rgba(CREAM, 190))
    d.rounded_rectangle([int((w - 62) * k), int(24 * k), int((w - 42) * k), int(40 * k)],
                        radius=int(3 * k), fill=rgba(CREAM, 160))


def _tabbar(img: Image.Image, d: ImageDraw.ImageDraw, w: int, h: int, k: float, active: int) -> None:
    y = h - int(122 * k)
    d.rectangle([0, y, w, h], fill=rgba((15, 14, 16)))
    d.line([(0, y), (w, y)], fill=rgba(CREAM, 22), width=max(1, int(k)))
    labels = ["Home", "Discover", "Library", "Reel", "Profile"]
    step = w / 5
    for i, label in enumerate(labels):
        cx = step * (i + 0.5)
        cy = y + int(40 * k)
        col = GOLD if i == active else (150, 143, 136)
        if i == 0:
            d.polygon([(cx - 12 * k, cy), (cx, cy - 13 * k), (cx + 12 * k, cy), (cx + 9 * k, cy),
                       (cx + 9 * k, cy + 12 * k), (cx - 9 * k, cy + 12 * k), (cx - 9 * k, cy)],
                      outline=rgba(col), width=max(2, int(2 * k)))
        elif i == 1:
            d.ellipse([cx - 12 * k, cy - 12 * k, cx + 12 * k, cy + 12 * k], outline=rgba(col), width=max(2, int(2 * k)))
            d.line([(cx + 6 * k, cy + 6 * k), (cx + 13 * k, cy + 13 * k)], fill=rgba(col), width=max(2, int(2 * k)))
        elif i == 2:
            for j in (-1, 0, 1):
                d.rounded_rectangle([cx + j * 9 * k - 3 * k, cy - 12 * k, cx + j * 9 * k + 3 * k, cy + 12 * k],
                                    radius=int(2 * k), fill=rgba(col))
        elif i == 3:
            d.polygon([(cx - 10 * k, cy - 13 * k), (cx + 13 * k, cy), (cx - 10 * k, cy + 13 * k)], fill=rgba(col))
        else:
            d.ellipse([cx - 8 * k, cy - 14 * k, cx + 8 * k, cy + 2 * k], outline=rgba(col), width=max(2, int(2 * k)))
            d.arc([cx - 14 * k, cy - 2 * k, cx + 14 * k, cy + 20 * k], 200, 340, fill=rgba(col), width=max(2, int(2 * k)))
        d.text((cx, y + int(78 * k)), label, font=sans(int(17 * k), "semi"), fill=rgba(col), anchor="ma")


def screen_home(w: int, h: int) -> Image.Image:
    k = w / 900.0
    img = Image.new("RGBA", (w, h), rgba(INK))
    d = ImageDraw.Draw(img, "RGBA")
    _status(d, w, k)
    d.text((int(44 * k), int(74 * k)), "Cineyra", font=serif(int(50 * k)), fill=rgba(CREAM))
    d.ellipse([int((w - 82) * k), int(76 * k), int((w - 34) * k), int(124 * k)], outline=rgba(CREAM, 120), width=int(2 * k))
    d.line([int((w - 56) * k), int(106 * k), int((w - 38) * k), int(124 * k)], fill=rgba(CREAM, 140), width=int(2 * k))
    hero = poster_art(w - int(88 * k), int(610 * k), ((38, 34, 30), (11, 10, 12)), "", 0)
    img.paste(hero, (int(44 * k), int(160 * k)))
    d = ImageDraw.Draw(img, "RGBA")
    d.text((int(78 * k), int(438 * k)), "The Gallerist", font=serif(int(58 * k)), fill=rgba(CREAM))
    d.text((int(78 * k), int(510 * k)), "Drama · 2h 8m · 8.6", font=sans(int(22 * k), "med"), fill=rgba(CREAM, 210))
    d.rounded_rectangle([int(78 * k), int(556 * k), int(214 * k), int(612 * k)], radius=int(28 * k), fill=rgba(GOLD))
    d.text((int(146 * k), int(584 * k)), "Save", font=sans(int(24 * k), "xb"), fill=rgba(INK), anchor="mm")
    d.text((int(244 * k), int(584 * k)), "Watchlist", font=sans(int(22 * k), "semi"), fill=rgba(CREAM, 190), anchor="lm")
    y = int(812 * k)
    d.text((int(44 * k), y), "For you", font=serif(int(38 * k)), fill=rgba(CREAM))
    d.text((int((w - 44) * k), y + int(12 * k)), "See all", font=sans(int(20 * k), "semi"), fill=rgba(GOLD), anchor="ra")
    titles = ["Monsoon Letters", "Paper Moon", "The Quiet Hour"]
    pw = int((w - 88 * k - 24 * k * 2) / 3)
    for i, t in enumerate(titles):
        p = poster_art(pw, int(330 * k), ((38, 48, 43), (15, 13, 16)) if i == 0 else
                       ((48, 35, 38), (14, 12, 15)) if i == 1 else ((32, 38, 52), (12, 12, 16)), t, int(16 * k))
        img.paste(p, (int(44 * k) + i * (pw + int(24 * k)), y + int(52 * k)))
    d = ImageDraw.Draw(img, "RGBA")
    d.rounded_rectangle([int(44 * k), int(1270 * k), int((w - 44)) * k, int(1396 * k)], radius=int(20 * k),
                        fill=rgba((28, 26, 28)), outline=rgba(CREAM, 26), width=max(1, int(k)))
    d.text((int(66 * k), int(1292 * k)), "Hill Town · S5 E4", font=sans(int(20 * k), "bold"), fill=rgba(CREAM))
    d.text((int(66 * k), int(1322 * k)), "Next episode · 42 min", font=sans(int(18 * k), "med"), fill=rgba(MUTED))
    d.rounded_rectangle([int(66 * k), int(1352 * k), int((w - 110) * k), int(1362 * k)], radius=int(5 * k), fill=rgba(CREAM, 28))
    d.rounded_rectangle([int(66 * k), int(1352 * k), int((66 + (w - 176) * 0.62) * k), int(1362 * k)], radius=int(5 * k), fill=rgba(GOLD))
    d.text((int(44 * k), int(1450 * k)), "Tonight", font=serif(int(36 * k)), fill=rgba(CREAM))
    d.text((int((w - 44) * k), int(1462 * k)), "3 picks", font=sans(int(18 * k), "semi"), fill=rgba(GOLD), anchor="ra")
    ton = [("Night Bus", (42, 40, 30)), ("Hill Town", (42, 34, 26)), ("Last Show", (30, 36, 36))]
    tw2 = int((w - 88 * k - 32 * k) / 3)
    for i, (t, pal) in enumerate(ton):
        p3 = poster_art(tw2, int(230 * k), (pal, (13, 12, 15)), t, int(14 * k))
        img.paste(p3, (int(44 * k) + i * (tw2 + int(16 * k)), int(1500 * k)))
    _tabbar(img, ImageDraw.Draw(img, "RGBA"), w, h, k, 0)
    return img.convert("RGB")


def screen_diary(w: int, h: int) -> Image.Image:
    k = w / 900.0
    img = Image.new("RGBA", (w, h), rgba(INK))
    d = ImageDraw.Draw(img, "RGBA")
    _status(d, w, k)
    d.text((int(44 * k), int(76 * k)), "Diary", font=serif(int(56 * k)), fill=rgba(CREAM))
    d.text((int((w - 44) * k), int(92 * k)), "23 Dec", font=sans(int(22 * k), "xb"), fill=rgba(GOLD), anchor="ra")
    d.text((int(44 * k), int(148 * k)), "128 films · 46 episodes", font=sans(int(20 * k), "med"), fill=rgba(MUTED))
    d.rounded_rectangle([int(40 * k), int(210 * k), int((w - 40) * k), int(900 * k)], radius=int(26 * k),
                        fill=rgba((25, 23, 25)), outline=rgba(CREAM, 26), width=max(1, int(k)))
    p = poster_art(int(210 * k), int(320 * k), ((46, 38, 28), (15, 13, 13)), "The Long Take", int(15 * k))
    img.paste(p, (int(70 * k), int(244 * k)))
    d = ImageDraw.Draw(img, "RGBA")
    d.text((int(306 * k), int(252 * k)), "The Long Take", font=serif(int(44 * k)), fill=rgba(CREAM))
    d.text((int(306 * k), int(310 * k)), "Watched today · Drama", font=sans(int(20 * k), "med"), fill=rgba(MUTED))
    d.text((int(306 * k), int(360 * k)), "10/10", font=sans(int(46 * k), "xb"), fill=rgba(GOLD))
    d.rounded_rectangle([int(306 * k), int(430 * k), int(458 * k), int(484 * k)], radius=int(27 * k), fill=rgba(GOLD))
    d.text((int(382 * k), int(457 * k)), "Go For It", font=sans(int(20 * k), "xb"), fill=rgba(INK), anchor="mm")
    for i, tag in enumerate(("Tense", "Slow-burn")):
        tw = int(102 * k + i * 8 * k)
        d.rounded_rectangle([int(306 * k), int(508 * k), int(306 * k + tw), int(556 * k)], radius=int(24 * k),
                            outline=rgba(GOLD, 90), width=max(1, int(k)))
        d.text((int(306 * k + tw / 2), int(532 * k)), tag, font=sans(int(18 * k), "semi"), fill=rgba(CREAM, 190), anchor="mm")
    d.text((int(70 * k), int(600 * k)), "Slow-burn that earns its ending.", font=serif_it(int(30 * k)), fill=rgba(CREAM, 200))
    d.text((int(70 * k), int(690 * k)), "A quiet, patient film that stays with you.", font=sans(int(19 * k), "med"), fill=rgba(MUTED))
    # second entry
    d.rounded_rectangle([int(40 * k), int(946 * k), int((w - 40) * k), int(1420 * k)], radius=int(26 * k),
                        fill=rgba((21, 20, 22)), outline=rgba(CREAM, 20), width=max(1, int(k)))
    p2 = poster_art(int(150 * k), int(230 * k), ((31, 38, 52), (13, 12, 15)), "Paper Moon", int(12 * k))
    img.paste(p2, (int(66 * k), int(974 * k)))
    d = ImageDraw.Draw(img, "RGBA")
    d.text((int(242 * k), int(986 * k)), "Paper Moon", font=serif(int(38 * k)), fill=rgba(CREAM))
    d.text((int(242 * k), int(1038 * k)), "Watched 21 Dec · 8/10", font=sans(int(19 * k), "med"), fill=rgba(MUTED))
    d.text((int(242 * k), int(1084 * k)), "Time Pass", font=sans(int(20 * k), "xb"), fill=rgba(GOLD))
    d.text((int(242 * k), int(1132 * k)), "Beautiful, but the ending drifts.", font=sans(int(19 * k), "med"), fill=rgba(MUTED))
    d.rounded_rectangle([int(40 * k), int(1460 * k), int((w - 40) * k), int(1780 * k)], radius=int(24 * k),
                        fill=rgba((20, 19, 21)), outline=rgba(CREAM, 18), width=max(1, int(k)))
    p3 = poster_art(int(120 * k), int(200 * k), ((74, 88, 78), (15, 13, 13)), "Monsoon Letters", int(11 * k))
    img.paste(p3, (int(66 * k), int(1490 * k)))
    d = ImageDraw.Draw(img, "RGBA")
    d.text((int(210 * k), int(1500 * k)), "Monsoon Letters", font=serif(int(34 * k)), fill=rgba(CREAM))
    d.text((int(210 * k), int(1548 * k)), "Watched 18 Dec · 9/10", font=sans(int(18 * k), "med"), fill=rgba(MUTED))
    d.text((int(210 * k), int(1594 * k)), "Go For It", font=sans(int(19 * k), "xb"), fill=rgba(GOLD))
    _tabbar(img, ImageDraw.Draw(img, "RGBA"), w, h, k, 2)
    return img.convert("RGB")


def screen_mood(w: int, h: int) -> Image.Image:
    k = w / 900.0
    img = Image.new("RGBA", (w, h), rgba(INK))
    d = ImageDraw.Draw(img, "RGBA")
    _status(d, w, k)
    d.text((int(44 * k), int(74 * k)), "MOOD MATCH", font=sans(int(19 * k), "xb"), fill=rgba(GOLD))
    d.text((int(44 * k), int(112 * k)), "What are you in", font=serif(int(50 * k)), fill=rgba(CREAM))
    d.text((int(44 * k), int(168 * k)), "the mood for?", font=serif_it(int(50 * k)), fill=rgba(GOLD_BRIGHT))
    y = int(268 * k)
    d.text((int(44 * k), y), "How do you want to feel?", font=sans(int(21 * k), "bold"), fill=rgba(CREAM))
    moods = ["Cozy", "Tense", "Hopeful", "Funny", "Dark", "Romantic"]
    x, yy = int(44 * k), y + int(38 * k)
    for i, m in enumerate(moods):
        tw = int((48 + len(m) * 12) * k)
        if x + tw > (w - 44) * k:
            x, yy = int(44 * k), yy + int(58 * k)
        active = m in ("Cozy", "Tense")
        d.rounded_rectangle([x, yy, x + tw, yy + int(46 * k)], radius=int(23 * k),
                            fill=rgba(GOLD) if active else rgba(PANEL),
                            outline=rgba(GOLD, 80) if not active else None, width=max(1, int(k)))
        d.text((x + tw // 2, yy + int(23 * k)), m, font=sans(int(19 * k), "semi"),
               fill=rgba(INK) if active else rgba(CREAM, 220), anchor="mm")
        x += tw + int(10 * k)
    y = int(500 * k)
    d.text((int(44 * k), y), "How much time?", font=sans(int(21 * k), "bold"), fill=rgba(CREAM))
    for i, t in enumerate(("Under 90 min", "90–120 min", "Any")):
        tw = int((170 if i == 0 else 130) * k)
        xx = int(44 * k) + sum(int((170 if j == 0 else 130) * k) + int(10 * k) for j in range(i))
        d.rounded_rectangle([xx, y + int(36 * k), xx + tw, y + int(82 * k)], radius=int(23 * k),
                            fill=rgba(GOLD) if i == 0 else rgba(PANEL),
                            outline=None if i == 0 else rgba(CREAM, 30), width=max(1, int(k)))
        d.text((xx + tw // 2, y + int(59 * k)), t, font=sans(int(19 * k), "semi"),
               fill=rgba(INK) if i == 0 else rgba(CREAM, 210), anchor="mm")
    y = int(640 * k)
    d.text((int(44 * k), y), "Who is watching?", font=sans(int(21 * k), "bold"), fill=rgba(CREAM))
    for i, t in enumerate(("Just me", "Partner", "Friends")):
        tw = int((120 if i == 0 else 118) * k)
        xx = int(44 * k) + i * int(128 * k)
        d.rounded_rectangle([xx, y + int(36 * k), xx + tw, y + int(82 * k)], radius=int(23 * k),
                            fill=rgba(GOLD) if i == 0 else rgba(PANEL),
                            outline=None if i == 0 else rgba(CREAM, 30), width=max(1, int(k)))
        d.text((xx + tw // 2, y + int(59 * k)), t, font=sans(int(19 * k), "semi"),
               fill=rgba(INK) if i == 0 else rgba(CREAM, 210), anchor="mm")
    d.rounded_rectangle([int(44 * k), int(790 * k), int((w - 44) * k), int(874 * k)], radius=int(42 * k), fill=rgba(GOLD))
    d.text((int(w / 2), int(832 * k)), "Show my matches", font=sans(int(24 * k), "xb"), fill=rgba(INK), anchor="mm")
    d.text((int(44 * k), int(920 * k)), "8 films matched", font=serif(int(36 * k)), fill=rgba(CREAM))
    d.text((int((w - 44) * k), int(934 * k)), "35% new", font=sans(int(19 * k), "semi"), fill=rgba(GOLD), anchor="ra")
    titles = ["Monsoon Letters", "The Quiet Hour", "Paper Moon"]
    pw = int((w - 88 * k - 32 * k) / 3)
    for i, t in enumerate(titles):
        p = poster_art(pw, int(350 * k), ((38, 48, 43), (15, 13, 16)) if i == 0 else
                       ((32, 38, 52), (12, 12, 16)) if i == 1 else ((48, 35, 38), (14, 12, 15)), t, int(14 * k))
        img.paste(p, (int(44 * k) + i * (pw + int(16 * k)), int(976 * k)))
    d = ImageDraw.Draw(img, "RGBA")
    d.rounded_rectangle([int(44 * k), int(1360 * k), int((w - 44) * k), int(1414 * k)], radius=int(27 * k),
                        fill=rgba((27, 25, 27)), outline=rgba(GOLD, 55), width=max(1, int(k)))
    d.text((int(64 * k), int(1387 * k)), "Because you loved Inception", font=sans(int(18 * k), "semi"),
           fill=rgba(CREAM, 210), anchor="lm")
    d.text((int(44 * k), int(1466 * k)), "More matches", font=serif(int(34 * k)), fill=rgba(CREAM))
    more = [("Night Bus", (42, 40, 30)), ("Last Show", (30, 36, 36)), ("Hill Town", (42, 34, 26))]
    mw = int((w - 88 * k - 32 * k) / 3)
    for i, (t, pal) in enumerate(more):
        p4 = poster_art(mw, int(300 * k), (pal, (13, 12, 15)), t, int(13 * k))
        img.paste(p4, (int(44 * k) + i * (mw + int(16 * k)), int(1516 * k)))
    _tabbar(img, ImageDraw.Draw(img, "RGBA"), w, h, k, 1)
    return img.convert("RGB")


def screen_calendar(w: int, h: int) -> Image.Image:
    k = w / 900.0
    img = Image.new("RGBA", (w, h), rgba(INK))
    d = ImageDraw.Draw(img, "RGBA")
    _status(d, w, k)
    d.text((int(44 * k), int(74 * k)), "Calendar", font=serif(int(54 * k)), fill=rgba(CREAM))
    d.text((int(44 * k), int(148 * k)), "December 2026", font=sans(int(21 * k), "semi"), fill=rgba(GOLD))
    d.text((int((w - 44) * k), int(150 * k)), "12 releases", font=sans(int(19 * k), "semi"), fill=rgba(MUTED), anchor="ra")
    days = ["S", "M", "T", "W", "T", "F", "S"]
    gx, gy = int(44 * k), int(210 * k)
    cw = (w - int(88 * k)) / 7
    for i, day in enumerate(days):
        d.text((gx + cw * (i + 0.5), gy), day, font=sans(int(17 * k), "semi"), fill=rgba(FAINT), anchor="ma")
    for i in range(31):
        row, col = divmod(i, 7)
        x = gx + cw * (col + 0.5)
        y = gy + int(44 * k) + row * int(74 * k)
        today = i == 22
        if today:
            d.ellipse([x - 24 * k, y - 24 * k, x + 24 * k, y + 24 * k], fill=rgba(GOLD))
        d.text((x, y), str(i + 1), font=sans(int(19 * k), "bold" if today else "med"),
               fill=rgba(INK) if today else rgba(CREAM, 205), anchor="mm")
        if i in (2, 9, 15, 23, 29):
            d.ellipse([x - 3 * k, y + 30 * k, x + 3 * k, y + 36 * k],
                      fill=rgba(GOLD) if i != 23 else rgba(CRIMSON))
    d.rounded_rectangle([int(40 * k), int(790 * k), int((w - 40) * k), int(1090 * k)], radius=int(24 * k),
                        fill=rgba((26, 24, 26)), outline=rgba(GOLD, 55), width=max(1, int(k)))
    p = poster_art(int(130 * k), int(190 * k), ((42, 34, 26), (14, 13, 13)), "Hill Town", int(12 * k))
    img.paste(p, (int(62 * k), int(812 * k)))
    d = ImageDraw.Draw(img, "RGBA")
    d.text((int(214 * k), int(820 * k)), "Hill Town", font=serif(int(38 * k)), fill=rgba(CREAM))
    d.text((int(214 * k), int(870 * k)), "S5 · Season premiere", font=sans(int(19 * k), "med"), fill=rgba(MUTED))
    d.text((int(214 * k), int(906 * k)), "Premiere in 3 days", font=sans(int(20 * k), "xb"), fill=rgba(GOLD))
    d.rounded_rectangle([int(214 * k), int(958 * k), int(354 * k), int(1010 * k)], radius=int(26 * k),
                        fill=rgba(GOLD))
    d.text((int(284 * k), int(984 * k)), "Remind me", font=sans(int(18 * k), "xb"), fill=rgba(INK), anchor="mm")
    d.rounded_rectangle([int(40 * k), int(1120 * k), int((w - 40) * k), int(1340 * k)], radius=int(24 * k),
                        fill=rgba((21, 20, 22)), outline=rgba(CREAM, 22), width=max(1, int(k)))
    d.text((int(64 * k), int(1144 * k)), "The Quiet Hour", font=serif(int(34 * k)), fill=rgba(CREAM))
    d.text((int(64 * k), int(1192 * k)), "In cinemas · 26 Dec", font=sans(int(19 * k), "med"), fill=rgba(MUTED))
    d.text((int(64 * k), int(1234 * k)), "Follow", font=sans(int(18 * k), "xb"), fill=rgba(GOLD))
    d.text((int(44 * k), int(1400 * k)), "This week", font=serif(int(34 * k)), fill=rgba(CREAM))
    for i, (t, sub) in enumerate((("Night Bus", "Season finale · 27 Dec"), ("Last Show", "New episode · 28 Dec"))):
        yy = int(1450 * k) + i * int(150 * k)
        d.rounded_rectangle([int(40 * k), yy, int((w - 40) * k), yy + int(130 * k)], radius=int(20 * k),
                            fill=rgba((21, 20, 22)), outline=rgba(CREAM, 18), width=max(1, int(k)))
        d.text((int(64 * k), yy + int(24 * k)), t, font=serif(int(30 * k)), fill=rgba(CREAM))
        d.text((int(64 * k), yy + int(64 * k)), sub, font=sans(int(18 * k), "med"), fill=rgba(MUTED))
        d.text((int((w - 70) * k), yy + int(64 * k)), "Follow", font=sans(int(17 * k), "xb"), fill=rgba(GOLD), anchor="ra")
    _tabbar(img, ImageDraw.Draw(img, "RGBA"), w, h, k, 1)
    return img.convert("RGB")


def screen_profile(w: int, h: int) -> Image.Image:
    k = w / 900.0
    img = Image.new("RGBA", (w, h), rgba(INK))
    d = ImageDraw.Draw(img, "RGBA")
    _status(d, w, k)
    d.text((int(44 * k), int(74 * k)), "Profile", font=serif(int(54 * k)), fill=rgba(CREAM))
    d.ellipse([int(44 * k), int(150 * k), int(154 * k), int(260 * k)], fill=rgba((55, 44, 39)), outline=rgba(GOLD, 90), width=max(1, int(k)))
    d.text((int(99 * k), int(205 * k)), "A", font=serif(int(50 * k)), fill=rgba(GOLD_BRIGHT), anchor="mm")
    d.text((int(174 * k), int(168 * k)), "Aarav", font=serif(int(38 * k)), fill=rgba(CREAM))
    d.text((int(174 * k), int(214 * k)), "@aarav", font=sans(int(19 * k), "med"), fill=rgba(MUTED))
    stats = [("128", "Watched"), ("34", "Watchlist"), ("21", "Reviews"), ("9", "Favourites")]
    sw = (w - int(88 * k)) / 4
    for i, (v, label) in enumerate(stats):
        x = int(44 * k) + sw * i
        d.text((x + sw / 2, int(300 * k)), v, font=serif(int(40 * k)), fill=rgba(GOLD if i == 3 else CREAM), anchor="ma")
        d.text((x + sw / 2, int(350 * k)), label, font=sans(int(17 * k), "semi"), fill=rgba(MUTED), anchor="ma")
    d.rounded_rectangle([int(44 * k), int(400 * k), int((w - 44) * k), int(500 * k)], radius=int(20 * k),
                        fill=rgba((25, 23, 25)), outline=rgba(CREAM, 24), width=max(1, int(k)))
    d.text((int(66 * k), int(420 * k)), "Watch time", font=sans(int(18 * k), "semi"), fill=rgba(MUTED))
    d.text((int(66 * k), int(448 * k)), "642 hrs", font=sans(int(30 * k), "xb"), fill=rgba(CREAM))
    d.rounded_rectangle([int(40 * k), int(548 * k), int((w - 40) * k), int(1230 * k)], radius=int(26 * k),
                        fill=rgba((28, 25, 22)), outline=rgba(GOLD, 65), width=int(2 * k))
    d.text((int(68 * k), int(574 * k)), "What your ratings say", font=sans(int(22 * k), "bold"), fill=rgba(CREAM))
    d.text((int(68 * k), int(612 * k)), "82%", font=serif(int(46 * k)), fill=rgba(GOLD))
    d.text((int(158 * k), int(638 * k)), "learned", font=sans(int(18 * k), "med"), fill=rgba(MUTED))
    d.text((int(68 * k), int(700 * k)), "GENRES", font=sans(int(15 * k), "xb"), fill=rgba(FAINT))
    for i, (label, pct) in enumerate((("Drama", 0.78), ("Thriller", 0.64), ("Sci-Fi", 0.51))):
        y = int(730 * k) + i * int(58 * k)
        d.text((int(68 * k), y), label, font=sans(int(18 * k), "semi"), fill=rgba(CREAM, 220))
        d.rounded_rectangle([int(200 * k), y + int(4 * k), int((w - 90) * k), y + int(16 * k)], radius=int(6 * k), fill=rgba(CREAM, 24))
        d.rounded_rectangle([int(200 * k), y + int(4 * k), int(200 * k + (w - 290) * pct), y + int(16 * k)], radius=int(6 * k), fill=rgba(GOLD))
    d.text((int(68 * k), int(930 * k)), "FEELINGS", font=sans(int(15 * k), "xb"), fill=rgba(FAINT))
    for i, (label, pct) in enumerate((("Tense", 0.71), ("Hopeful", 0.58))):
        y = int(960 * k) + i * int(58 * k)
        d.text((int(68 * k), y), label, font=sans(int(18 * k), "semi"), fill=rgba(CREAM, 220))
        d.rounded_rectangle([int(200 * k), y + int(4 * k), int((w - 90) * k), y + int(16 * k)], radius=int(6 * k), fill=rgba(CREAM, 24))
        d.rounded_rectangle([int(200 * k), y + int(4 * k), int(200 * k + (w - 290) * pct), y + int(16 * k)], radius=int(6 * k), fill=rgba(GOLD_BRIGHT))
    d.rounded_rectangle([int(68 * k), int(1268 * k), int(320 * k), int(1332 * k)], radius=int(32 * k),
                        fill=rgba(GOLD))
    d.text((int(194 * k), int(1300 * k)), "Mood Match", font=sans(int(18 * k), "xb"), fill=rgba(INK), anchor="mm")
    d.text((int(44 * k), int(1400 * k)), "Recent reviews", font=serif(int(32 * k)), fill=rgba(CREAM))
    for i, (t, v) in enumerate((("The Long Take", "Perfection"), ("Paper Moon", "Time Pass"))):
        yy = int(1450 * k) + i * int(120 * k)
        d.rounded_rectangle([int(44 * k), yy, int((w - 44) * k), yy + int(104 * k)], radius=int(18 * k),
                            fill=rgba((22, 21, 23)), outline=rgba(CREAM, 18), width=max(1, int(k)))
        d.text((int(64 * k), yy + int(20 * k)), t, font=sans(int(19 * k), "bold"), fill=rgba(CREAM))
        d.text((int(64 * k), yy + int(54 * k)), v, font=sans(int(17 * k), "xb"), fill=rgba(GOLD))
    _tabbar(img, ImageDraw.Draw(img, "RGBA"), w, h, k, 4)
    return img.convert("RGB")


def screen_feed(w: int, h: int) -> Image.Image:
    k = w / 900.0
    img = Image.new("RGBA", (w, h), rgba(INK))
    d = ImageDraw.Draw(img, "RGBA")
    _status(d, w, k)
    d.text((int(44 * k), int(74 * k)), "The Reel", font=serif(int(54 * k)), fill=rgba(CREAM))
    d.rounded_rectangle([int(44 * k), int(150 * k), int(210 * k), int(198 * k)], radius=int(24 * k), fill=rgba(GOLD))
    d.text((int(127 * k), int(174 * k)), "Reviews", font=sans(int(18 * k), "xb"), fill=rgba(INK), anchor="mm")
    d.text((int(270 * k), int(174 * k)), "Friends", font=sans(int(18 * k), "semi"), fill=rgba(MUTED), anchor="mm")
    d.rounded_rectangle([int(40 * k), int(230 * k), int((w - 40) * k), int(1100 * k)], radius=int(26 * k),
                        fill=rgba((24, 22, 24)), outline=rgba(CREAM, 24), width=max(1, int(k)))
    d.ellipse([int(66 * k), int(258 * k), int(126 * k), int(318 * k)], fill=rgba((58, 47, 41)))
    d.text((int(96 * k), int(288 * k)), "M", font=serif(int(32 * k)), fill=rgba(GOLD_BRIGHT), anchor="mm")
    d.text((int(144 * k), int(262 * k)), "Meera", font=sans(int(21 * k), "bold"), fill=rgba(CREAM))
    d.text((int(144 * k), int(294 * k)), "2h ago", font=sans(int(17 * k), "med"), fill=rgba(MUTED))
    d.rounded_rectangle([int(66 * k), int(344 * k), int(466 * k), int(400 * k)], radius=int(28 * k),
                        fill=rgba(GOLD))
    d.text((int(266 * k), int(372 * k)), "Perfection · 10/10", font=sans(int(19 * k), "xb"), fill=rgba(INK), anchor="mm")
    d.text((int(66 * k), int(438 * k)), "“Slow-burn that earns", font=serif(int(38 * k)), fill=rgba(CREAM))
    d.text((int(66 * k), int(490 * k)), "its ending.”", font=serif_it(int(38 * k)), fill=rgba(GOLD_BRIGHT))
    p = poster_art(int(190 * k), int(280 * k), ((45, 37, 29), (15, 13, 13)), "The Long Take", int(13 * k))
    img.paste(p, (int(66 * k), int(590 * k)))
    d = ImageDraw.Draw(img, "RGBA")
    for i, tag in enumerate(("Tense", "Slow-burn")):
        xx = int(766 * k) if i == 0 else int(766 * k)
        yy = int(590 * k) + i * int(66 * k)
        d.rounded_rectangle([xx, yy, xx + int(120 * k), yy + int(50 * k)], radius=int(25 * k),
                            outline=rgba(GOLD, 80), width=max(1, int(k)))
        d.text((xx + int(60 * k), yy + int(25 * k)), tag, font=sans(int(16 * k), "semi"), fill=rgba(CREAM, 200), anchor="mm")
    d.text((int(66 * k), int(912 * k)), "Spoiler-free · 18 likes", font=sans(int(18 * k), "med"), fill=rgba(MUTED))
    d.rounded_rectangle([int(40 * k), int(1140 * k), int((w - 40) * k), int(1520 * k)], radius=int(26 * k),
                        fill=rgba((20, 19, 21)), outline=rgba(CREAM, 20), width=max(1, int(k)))
    d.ellipse([int(66 * k), int(1166 * k), int(118 * k), int(1218 * k)], fill=rgba((38, 44, 50)))
    d.text((int(92 * k), int(1192 * k)), "R", font=serif(int(26 * k)), fill=rgba(CREAM), anchor="mm")
    d.text((int(136 * k), int(1168 * k)), "Rohan", font=sans(int(19 * k), "bold"), fill=rgba(CREAM))
    d.text((int(136 * k), int(1198 * k)), "Yesterday", font=sans(int(16 * k), "med"), fill=rgba(MUTED))
    d.text((int(66 * k), int(1260 * k)), "Go For It · 8/10", font=sans(int(19 * k), "xb"), fill=rgba(GOLD))
    d.text((int(66 * k), int(1310 * k)), "Big screen, bigger sound.", font=sans(int(19 * k), "med"), fill=rgba(CREAM, 210))
    d.text((int(44 * k), int(1580 * k)), "Trending verdicts", font=serif(int(32 * k)), fill=rgba(CREAM))
    for i, t in enumerate(("Bakwaas", "Time Pass", "Go For It", "Perfection")):
        xx = int(44 * k) + i * int(198 * k)
        d.rounded_rectangle([xx, int(1634 * k), xx + int(184 * k), int(1690 * k)], radius=int(28 * k),
                            outline=rgba(GOLD, 70), width=max(1, int(k)))
        d.text((xx + int(92 * k), int(1662 * k)), t, font=sans(int(16 * k), "semi"), fill=rgba(CREAM, 205), anchor="mm")
    _tabbar(img, ImageDraw.Draw(img, "RGBA"), w, h, k, 3)
    return img.convert("RGB")


def screen_discover(w: int, h: int) -> Image.Image:
    k = w / 900.0
    img = Image.new("RGBA", (w, h), rgba(INK))
    d = ImageDraw.Draw(img, "RGBA")
    _status(d, w, k)
    d.text((int(44 * k), int(74 * k)), "Discover", font=serif(int(54 * k)), fill=rgba(CREAM))
    d.rounded_rectangle([int(44 * k), int(148 * k), int((w - 44) * k), int(212 * k)], radius=int(32 * k),
                        fill=rgba((28, 26, 28)), outline=rgba(CREAM, 26), width=max(1, int(k)))
    d.text((int(76 * k), int(180 * k)), "Search films, shows, people", font=sans(int(19 * k), "med"),
           fill=rgba(FAINT), anchor="lm")
    d.text((int(44 * k), int(250 * k)), "For you", font=serif(int(40 * k)), fill=rgba(CREAM))
    d.text((int((w - 44) * k), int(264 * k)), "35% new", font=sans(int(18 * k), "semi"), fill=rgba(GOLD), anchor="ra")
    titles = [("Monsoon Letters", (38, 48, 43)), ("Paper Moon", (48, 35, 38)), ("The Quiet Hour", (32, 38, 52)),
              ("Night Bus", (42, 40, 30)), ("Hill Town", (42, 34, 26)), ("Last Show", (30, 36, 36))]
    pw = int((w - 88 * k - 32 * k) / 3)
    ph = int(320 * k)
    for i, (title, pal) in enumerate(titles):
        row, col = divmod(i, 3)
        x = int(44 * k) + col * (pw + int(16 * k))
        y = int(318 * k) + row * int(430 * k)
        p = poster_art(pw, ph, (pal, (13, 12, 15)), title, int(13 * k))
        img.paste(p, (x, y))
        d = ImageDraw.Draw(img, "RGBA")
        d.text((x, y + ph + int(14 * k)), title, font=sans(int(17 * k), "bold"), fill=rgba(CREAM, 220))
        d.text((x, y + ph + int(42 * k)), "Because you loved…", font=sans(int(14 * k), "semi"), fill=rgba(GOLD, 185))
    d.rounded_rectangle([int(44 * k), int(1220 * k), int((w - 44) * k), int(1284 * k)], radius=int(32 * k),
                        fill=rgba((24, 23, 25)), outline=rgba(GOLD, 55), width=max(1, int(k)))
    d.ellipse([int(64 * k), int(1242 * k), int(80 * k), int(1258 * k)], fill=rgba(GREEN))
    d.text((int(96 * k), int(1252 * k)), "Offline picks · saved catalog", font=sans(int(18 * k), "semi"),
           fill=rgba(CREAM, 210), anchor="lm")
    d.text((int(44 * k), int(1340 * k)), "New this week", font=serif(int(34 * k)), fill=rgba(CREAM))
    new = [("The Long Take", (46, 38, 28)), ("Night Bus", (42, 40, 30)), ("Last Show", (30, 36, 36))]
    nw = int((w - 88 * k - 32 * k) / 3)
    for i, (t, pal) in enumerate(new):
        p5 = poster_art(nw, int(300 * k), (pal, (13, 12, 15)), t, int(13 * k))
        img.paste(p5, (int(44 * k) + i * (nw + int(16 * k)), int(1390 * k)))
    _tabbar(img, ImageDraw.Draw(img, "RGBA"), w, h, k, 1)
    return img.convert("RGB")


SCREENS = {
    "home": screen_home,
    "diary": screen_diary,
    "mood": screen_mood,
    "calendar": screen_calendar,
    "profile": screen_profile,
    "feed": screen_feed,
    "discover": screen_discover,
}


# ---------------------------------------------------------------------------
# Canvas furniture: headline, phone, widgets, ribbon
# ---------------------------------------------------------------------------

def phone_frame(screen: Image.Image, w: int, h: int) -> Image.Image:
    pad = max(4, int(w * 0.008))
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    r = int(w * 0.118)
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=r, fill=rgba((22, 21, 24)), outline=rgba((62, 60, 67)), width=pad)
    inset = max(5, int(w * 0.026))
    sw, sh = w - inset * 2, h - inset * 2
    mask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, sw - 1, sh - 1], radius=int(r * 0.9), fill=255)
    img.paste(screen.resize((sw, sh), Image.Resampling.LANCZOS), (inset, inset), mask)
    d.rounded_rectangle([int(w * 0.35), int(h * 0.012), int(w * 0.65), int(h * 0.012 + w * 0.07)],
                        radius=int(w * 0.035), fill=rgba((0, 0, 0)))
    # side buttons
    d.rounded_rectangle([-pad, int(h * 0.20), 0, int(h * 0.28)], radius=pad, fill=rgba((48, 46, 52)))
    d.rounded_rectangle([-pad, int(h * 0.31), 0, int(h * 0.38)], radius=pad, fill=rgba((48, 46, 52)))
    d.rounded_rectangle([w, int(h * 0.24), w + pad, int(h * 0.34)], radius=pad, fill=rgba((48, 46, 52)))
    return img


def draw_headline(master: Image.Image, slot_x: int, spec: dict, W: int, H: int) -> None:
    d = ImageDraw.Draw(master)
    scale = W / 1320
    margin = int(84 * scale)
    top = int(118 * H / 2868)
    eye_size = max(18, int(29 * scale))
    # Pillow has no letter-spacing; draw the eyebrow on an overlay with manual tracking.
    overlay = Image.new("RGBA", (W, int(H * 0.26)), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    x = margin
    ef = sans(eye_size, "xb")
    for ch in spec["eyebrow"]:
        od.text((x, top), ch, font=ef, fill=rgba(GOLD))
        x += od.textlength(ch, font=ef) + int(8 * scale)
    master.alpha_composite(overlay, (slot_x, 0))

    lines = spec.get("break") or [spec["headline"]]
    accent = set(spec["accent"].lower().replace(".", "").split())
    max_width = int(W - 2 * margin)

    def styled(word: str) -> ImageFont.FreeTypeFont:
        return serif_it(size) if word.lower().strip(".,!?").replace("'s", "") in accent or word.lower().strip(".,!?") in accent else serif(size)

    size = int(152 * scale)
    while size > int(110 * scale):
        widths = []
        for line in lines:
            f_space = serif(size)
            total = 0
            for word in line.split():
                total += d.textlength(word, font=styled(word)) + d.textlength(" ", font=f_space)
            widths.append(total)
        if max(widths) <= max_width:
            break
        size -= 4

    y = top + int(54 * scale)
    for line in lines:
        x = margin
        for word in line.split():
            f = styled(word)
            col = GOLD_BRIGHT if f is serif_it(size) else CREAM
            d.text((slot_x + x, y), word, font=f, fill=rgba(col))
            x += d.textlength(word, font=f) + d.textlength(" ", font=serif(size))
        y += int(size * 1.02)
    rule_y = min(y + int(14 * scale), int(H * 0.245))
    d.rounded_rectangle([slot_x + margin, rule_y, slot_x + margin + int(92 * scale), rule_y + max(3, int(4 * scale))],
                        radius=max(1, int(2 * scale)), fill=rgba(GOLD))


def draw_widget(master: Image.Image, x: int, y: int, text: str, kind: str, W: int, angle: float = 0.0) -> None:
    scale = W / 1320
    fs = max(18, int(35 * scale))
    f = sans(fs, "xb" if kind == "gold" else "bold")
    pad_x, pad_y = int(34 * scale), int(20 * scale)
    has_check = "✓" in text
    label = text.replace("✓", "").strip()
    probe = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
    tw = probe.textlength(label, font=f)
    tick_w = int(36 * scale) if has_check else 0
    w = int(tw + pad_x * 2 + tick_w)
    h = int(fs + pad_y * 2)
    card = Image.new("RGBA", (w + 40, h + 40), (0, 0, 0, 0))
    cd = ImageDraw.Draw(card)
    box = [20, 20, 20 + w, 20 + h]
    tick = rgba(INK) if kind == "gold" else rgba(GOLD_BRIGHT)

    def check(cx: int, cy: int) -> None:
        cd.line([(cx - int(9 * scale), cy), (cx - int(2 * scale), cy + int(7 * scale)),
                 (cx + int(11 * scale), cy - int(8 * scale))], fill=tick,
                width=max(2, int(4 * scale)), joint="curve")

    if kind == "gold":
        cd.rounded_rectangle(box, radius=int(h * 0.36), fill=rgba(GOLD))
        cd.text((20 + w / 2 - (tick_w // 2), 20 + h / 2), label, font=f, fill=rgba(INK), anchor="mm")
        if has_check:
            check(20 + w - int(24 * scale), 20 + h // 2)
    elif kind == "muted":
        cd.rounded_rectangle(box, radius=int(h * 0.34), fill=rgba((20, 19, 21), 225),
                             outline=rgba(CREAM, 70), width=max(1, int(2 * scale)))
        cd.text((20 + w / 2 - (tick_w // 2), 20 + h / 2), label, font=f, fill=rgba(CREAM, 185), anchor="mm")
        if has_check:
            check(20 + w - int(24 * scale), 20 + h // 2)
    else:
        cd.rounded_rectangle(box, radius=int(h * 0.34), fill=rgba((21, 20, 23), 245),
                             outline=rgba(GOLD), width=max(2, int(3 * scale)))
        cd.ellipse([20 + int(17 * scale), 20 + h / 2 - int(5 * scale),
                    20 + int(27 * scale), 20 + h / 2 + int(5 * scale)], fill=rgba(GOLD))
        cd.text((20 + int(37 * scale), 20 + h / 2), label, font=f, fill=rgba(CREAM), anchor="lm")
        if has_check:
            check(20 + int(37 * scale) + tw + int(4 * scale), 20 + h // 2)
    if angle:
        card = card.rotate(-angle, expand=True, resample=Image.Resampling.BICUBIC)
    place(master, card, x + card.width // 2, y + card.height // 2, 0, shadow=True, shadow_alpha=110)


def draw_widget(master: Image.Image, x: int, y: int, text: str, kind: str, W: int, angle: float = 0.0) -> None:
    scale = W / 1320
    fs = max(18, int(35 * scale))
    f = sans(fs, "xb" if kind == "gold" else "bold")
    pad_x, pad_y = int(34 * scale), int(20 * scale)
    probe = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
    tw = probe.textlength(text, font=f)
    w = int(tw + pad_x * 2)
    h = int(fs + pad_y * 2)
    card = Image.new("RGBA", (w + 36, h + 36), (0, 0, 0, 0))
    cd = ImageDraw.Draw(card)
    box = [18, 18, 18 + w, 18 + h]
    if kind == "gold":
        cd.rounded_rectangle(box, radius=int(h * 0.36), fill=rgba(GOLD))
        cd.text((18 + w / 2, 18 + h / 2), text, font=f, fill=rgba(INK), anchor="mm")
    elif kind == "muted":
        cd.rounded_rectangle(box, radius=int(h * 0.34), fill=rgba((20, 19, 21), 225),
                             outline=rgba(CREAM, 70), width=max(1, int(2 * scale)))
        cd.text((18 + w / 2, 18 + h / 2), text, font=f, fill=rgba(CREAM, 180), anchor="mm")
    else:
        cd.rounded_rectangle(box, radius=int(h * 0.34), fill=rgba((21, 20, 23), 242),
                             outline=rgba(GOLD), width=max(2, int(3 * scale)))
        cd.ellipse([18 + int(18 * scale), 18 + h / 2 - int(5 * scale),
                    18 + int(28 * scale), 18 + h / 2 + int(5 * scale)], fill=rgba(GOLD))
        cd.text((18 + int(38 * scale), 18 + h / 2), text, font=f, fill=rgba(CREAM), anchor="lm")
    if angle:
        card = card.rotate(-angle, expand=True, resample=Image.Resampling.BICUBIC)
    place(master, card, x + card.width // 2, y + card.height // 2, 0, shadow=True, shadow_alpha=110)


def _ribbon_path(W: int, H: int) -> tuple[list[tuple[float, float]], list[float]]:
    keys = [
        (0.00, 0.38), (0.07, 0.44), (0.14, 0.55), (0.21, 0.68), (0.28, 0.74),
        (0.35, 0.65), (0.43, 0.50), (0.50, 0.36), (0.57, 0.41), (0.64, 0.55),
        (0.71, 0.69), (0.78, 0.62), (0.86, 0.48), (0.93, 0.57), (1.00, 0.64),
    ]
    pts = [(x * W, y * H) for x, y in keys]
    out = []
    samples = 34
    for i in range(len(pts) - 1):
        p0 = pts[max(0, i - 1)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(len(pts) - 1, i + 2)]
        for s in range(samples):
            t = s / samples
            t2, t3 = t * t, t * t * t
            x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3)
            y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
            out.append((x, y))
    out.append(pts[-1])
    th = [210 + 64 * math.sin(i / max(1, len(out) - 1) * math.tau * 1.15 + 0.4) for i in range(len(out))]
    return out, th


def draw_ribbon(master: Image.Image, W: int, H: int) -> None:
    path, thick = _ribbon_path(W, H)
    # normals
    upper, lower = [], []
    for i, (x, y) in enumerate(path):
        j = min(len(path) - 1, i + 1)
        k = max(0, i - 1)
        dx, dy = path[j][0] - path[k][0], path[j][1] - path[k][1]
        ln = math.hypot(dx, dy) or 1
        nx, ny = -dy / ln, dx / ln
        upper.append((x + nx * thick[i], y + ny * thick[i]))
        lower.append((x - nx * thick[i], y - ny * thick[i]))
    d = ImageDraw.Draw(master, "RGBA")
    # depth shadow
    off = int(26 * W / 1320)
    d.polygon([(x + off, y + off * 1.6) for x, y in upper] + [(x + off, y + off * 1.6) for x, y in reversed(lower)],
              fill=(0, 0, 0, 130))
    d.polygon(upper + list(reversed(lower)), fill=rgba((48, 39, 28)))
    d.line(upper, fill=rgba(GOLD, 50), width=max(10, int(30 * W / 1320)), joint="curve")
    d.line(lower, fill=rgba(GOLD, 50), width=max(10, int(30 * W / 1320)), joint="curve")
    d.line(upper, fill=rgba(GOLD_DEEP), width=max(5, int(15 * W / 1320)), joint="curve")
    d.line(lower, fill=rgba(GOLD_DEEP), width=max(5, int(15 * W / 1320)), joint="curve")
    d.line(upper, fill=rgba(GOLD), width=max(2, int(7 * W / 1320)), joint="curve")
    d.line(lower, fill=rgba(GOLD), width=max(2, int(7 * W / 1320)), joint="curve")
    d.line([(x, y - thick[i] * 0.16) for i, (x, y) in enumerate(path)], fill=(255, 248, 226, 74),
           width=max(2, int(6 * W / 1320)), joint="curve")
    # inner light
    mid_up = [(x - nx * thick[i] * 0.55, y - ny * thick[i] * 0.55) for i, (x, y) in enumerate(path)]
    d.line(mid_up, fill=(255, 246, 220, 42), width=max(3, int(8 * W / 1320)), joint="curve")
    # sprocket holes
    step = max(54, int(82 * W / 1320))
    hole_w, hole_h = max(12, int(26 * W / 1320)), max(16, int(38 * W / 1320))
    for i, (x, y) in enumerate(path):
        if i % 5:
            continue
        j = min(len(path) - 1, i + 1)
        k = max(0, i - 1)
        ang = math.atan2(path[j][1] - path[k][1], path[j][0] - path[k][0])
        for side in (-1, 1):
            hx = x + math.cos(ang + math.pi / 2) * thick[i] * 0.58 * side
            hy = y + math.sin(ang + math.pi / 2) * thick[i] * 0.58 * side
            pts = []
            for sx, sy in ((-hole_w / 2, -hole_h / 2), (hole_w / 2, -hole_h / 2),
                           (hole_w / 2, hole_h / 2), (-hole_w / 2, hole_h / 2)):
                pts.append((hx + sx * math.cos(ang) - sy * math.sin(ang),
                            hy + sx * math.sin(ang) + sy * math.cos(ang)))
            d.polygon(pts, fill=rgba((246, 226, 190), 188))
    # frame dividers
    for i in range(8, len(path) - 8, 26):
        x, y = path[i]
        j = min(len(path) - 1, i + 1)
        k = max(0, i - 1)
        ang = math.atan2(path[j][1] - path[k][1], path[j][0] - path[k][0])
        nx, ny = -math.sin(ang), math.cos(ang)
        d.line([(x + nx * thick[i], y + ny * thick[i]), (x - nx * thick[i], y - ny * thick[i])],
               fill=(255, 247, 226, 26), width=max(2, int(4 * W / 1320)))
    # gold dust
    rnd = random.Random(7)
    for _ in range(150):
        x = rnd.randint(0, W - 1)
        i = min(len(path) - 1, int(x / W * (len(path) - 1)))
        y = path[i][1] + rnd.randint(int(-thick[i] * 2), int(thick[i] * 2))
        r = rnd.randint(2, 7) * W / 1320
        d.ellipse([x - r, y - r, x + r, y + r], fill=rgba(GOLD_BRIGHT, rnd.randint(40, 140)))


# ---------------------------------------------------------------------------
# Slot specs
# ---------------------------------------------------------------------------

SLOTS = [
    {
        "stem": "01-movie-tv-diary",
        "eyebrow": "THE WHOLE APP",
        "headline": "Your movie diary and TV tracker",
        "break": ["Your movie diary", "and TV tracker"],
        "accent": "TV tracker",
        "screen": "home",
        "phone": dict(hf=0.68, cx=0.50, top=0.27, angle=0.0),
        "widgets": [
            ("Film logged ✓", 0.020, 0.355, "proof", -2.0),
            ("Episode tracked ✓", 0.640, 0.470, "proof", 2.0),
            ("Watchlist · 4", 0.090, 0.640, "muted", 0.0),
        ],
        "props": [("reel", 0.870, 0.255, 0.175, -12), ("clapper", 0.040, 0.815, 0.155, 8)],
        "slice": "Ribbon enters mid-left, lifts behind the phone's shoulder and exits right below the fold.",
        "swipe": "The ribbon is cut by the right edge mid-curve; the eye has to see where it lands.",
    },
    {
        "stem": "02-watched-it-logged",
        "eyebrow": "THE MAIN JOB",
        "headline": "Watched it? It's already logged.",
        "break": ["Watched it?", "It's already logged."],
        "accent": "logged.",
        "screen": "diary",
        "phone": dict(hf=0.70, cx=0.52, top=0.28, angle=-6.0),
        "widgets": [
            ("Just watched", 0.030, 0.395, "muted", -3.0),
            ("Logged ✓ 10/10", 0.052, 0.470, "proof", 2.0),
            ("Go For It", 0.255, 0.715, "gold", -2.0),
        ],
        "props": [("pen", 0.870, 0.200, 0.165, 18), ("ticket", 0.800, 0.760, 0.145, -8)],
        "slice": "Ribbon dives to its lowest point under the phone, then climbs toward the right edge.",
        "swipe": "Before/after cards resolve in one step; the rising ribbon shows the story continues.",
    },
    {
        "stem": "03-mood-match",
        "eyebrow": "MOOD MATCH",
        "headline": "Pick a mood. Get a movie.",
        "break": ["Pick a mood.", "Get a movie."],
        "accent": "mood",
        "screen": "mood",
        "phone": dict(hf=0.77, cx=0.50, top=0.23, angle=0.0),
        "widgets": [
            ("Cozy · 90 min", 0.035, 0.405, "muted", -2.0),
            ("8 films matched", 0.615, 0.505, "proof", 2.0),
            ("Because you loved Inception", 0.080, 0.755, "proof", -1.0),
        ],
        "props": [("popcorn", 0.025, 0.700, 0.165, 6), ("star", 0.900, 0.285, 0.095, 0)],
        "slice": "Ribbon peaks behind the phone crown, framing the biggest device in the set.",
        "swipe": "The only mood→lineup payoff in the category; the result card spills off the phone.",
    },
    {
        "stem": "04-episodes-reminders",
        "eyebrow": "EPISODES + REMINDERS",
        "headline": "Never miss the next episode",
        "break": ["Never miss", "the next episode"],
        "accent": "next episode",
        "screen": "calendar",
        "phone": dict(hf=0.73, cx=0.47, top=0.32, angle=5.0),
        "widgets": [
            ("Premiere in 3 days", 0.040, 0.340, "proof", 2.0),
            ("Remind me ✓", 0.640, 0.455, "gold", -2.0),
            ("12 releases this month", 0.100, 0.780, "muted", -2.0),
        ],
        "props": [("remote", 0.025, 0.730, 0.165, -14), ("calendar", 0.855, 0.300, 0.135, 10)],
        "slice": "Ribbon crosses the phone's midsection on a rising diagonal; the bottom crop hides the bezel.",
        "swipe": "A dated promise ('3 days') creates urgency, and the phone crop pulls the next panel in.",
    },
    {
        "stem": "05-taste-dna",
        "eyebrow": "TASTE DNA",
        "headline": "See what your taste says",
        "break": ["See what", "your taste says"],
        "accent": "taste",
        "screen": "profile",
        "phone": dict(hf=0.67, cx=0.54, top=0.29, angle=0.0),
        "widgets": [
            ("82% learned", 0.030, 0.380, "proof", -2.0),
            ("Drama 78%", 0.680, 0.450, "muted", 2.0),
            ("Tense 71%", 0.070, 0.610, "muted", -1.0),
        ],
        "props": [("helix", 0.020, 0.315, 0.215, 0), ("star", 0.905, 0.255, 0.085, 0)],
        "slice": "Ribbon runs low and flat like a baseline under the profile bars, then hooks upward.",
        "swipe": "The bars make a private taste profile visible; the helix is the tallest object in the set.",
    },
    {
        "stem": "06-real-verdicts",
        "eyebrow": "REAL VERDICTS",
        "headline": "Know if it's worth watching",
        "break": ["Know if it's", "worth watching"],
        "accent": "worth watching",
        "screen": "feed",
        "phone": dict(hf=0.70, cx=0.48, top=0.32, angle=-4.0),
        "widgets": [
            ("Bakwaas → Perfection", 0.035, 0.315, "proof", -2.0),
            ("Perfection · 10/10", 0.600, 0.480, "gold", 2.0),
            ("Slow-burn that earns it", 0.090, 0.735, "proof", -1.0),
        ],
        "props": [("quill", 0.865, 0.180, 0.140, 18), ("megaphone", 0.040, 0.700, 0.170, -10)],
        "slice": "Ribbon swings upward behind the phone, cresting where the verdict ladder sits.",
        "swipe": "The four-word verdict ladder is unfamiliar and funny; users swipe to decode it.",
    },
    {
        "stem": "07-free-no-ads",
        "eyebrow": "THE CLOSER",
        "headline": "Free. No ads. No paywall.",
        "break": ["Free. No ads.", "No paywall."],
        "accent": "No paywall.",
        "screen": "discover",
        "phone": dict(hf=0.73, cx=0.51, top=0.30, angle=0.0),
        "widgets": [
            ("₹0 forever", 0.040, 0.370, "proof", -2.0),
            ("No ads", 0.720, 0.455, "muted", 2.0),
            ("No paywall", 0.080, 0.545, "muted", -1.0),
        ],
        "props": [("laurel", 0.875, 0.245, 0.155, 0), ("reel", 0.040, 0.720, 0.145, 12)],
        "slice": "Ribbon descends into a loose curl at the right edge, closing the loop back to the reel in slot 1.",
        "swipe": "No need: this is the close. The curl mirrors slot 1 so the set reads as one object.",
    },
]


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------

def build(width: int, height: int, tag: str) -> tuple[list[Image.Image], Image.Image]:
    W, H = width, height
    master = linear_gradient(W * 7, H, (21, 20, 23), (8, 8, 9)).convert("RGBA")
    # base vignette per slot
    for i in range(7):
        add_glow(master, i * W + W * 0.82, H * 0.06, int(W * 1.05), (175, 141, 83), 26)
        add_glow(master, i * W + W * 0.10, H * 0.92, int(W * 0.8), (90, 51, 40), 12)
    draw_ribbon(master, W * 7, H)
    for i, spec in enumerate(SLOTS):
        sx = i * W
        draw_headline(master, sx, spec, W, H)
        ph = spec["phone"]
        pw = int(ph["hf"] * H * 0.458)
        phh = int(ph["hf"] * H)
        screen = SCREENS[spec["screen"]](pw, phh)
        phone = phone_frame(screen, pw, phh)
        cx = sx + ph["cx"] * W
        cy = ph["top"] * H + phh / 2
        place(master, phone, int(cx), int(cy), ph["angle"], shadow=True, shadow_alpha=170)
        # props behind or in front as specified; all in front for depth
        for name, px, py, ps, ang in spec["props"]:
            prop = PROPS[name](int(ps * W))
            place(master, prop, int(sx + px * W), int(py * H), ang, shadow=True, shadow_alpha=120)
        d = ImageDraw.Draw(master, "RGBA")
        for text, wx, wy, kind, ang in spec["widgets"]:
            x = int(sx + wx * W)
            y = int(wy * H)
            draw_widget(master, x, y, text, kind, W, ang)
        # slot separator (not exported; preview only)
        if i:
            d.line([(sx, 0), (sx, H)], fill=(255, 255, 255, 10), width=max(1, W // 660))
    slices = []
    out_dir = OUT / ("apple/iphone/mockups" if tag == "iphone" else "play/mockups")
    out_dir.mkdir(parents=True, exist_ok=True)
    for i, spec in enumerate(SLOTS):
        im = master.crop((i * W, 0, (i + 1) * W, H)).convert("RGB")
        im.save(out_dir / f"{spec['stem']}.png", optimize=True)
        slices.append(im)
    base = OUT / ("apple/iphone" if tag == "iphone" else "play")
    master.convert("RGB").save(base / f"panorama-{W * 7}x{H}.png", optimize=True)
    return slices, master


def contact_sheet(slices: list[Image.Image], tag: str) -> None:
    prev_w, prev_h = 330, 717
    sheet = Image.new("RGB", (prev_w * 7, prev_h), INK)
    for i, im in enumerate(slices):
        sheet.paste(im.resize((prev_w, prev_h), Image.Resampling.LANCZOS), (i * prev_w, 0))
    out = OUT / "preview"
    out.mkdir(parents=True, exist_ok=True)
    sheet.save(out / f"{tag}-contact-sheet.png", optimize=True)


def main() -> None:
    for tag, w, h in (("iphone", 1320, 2868), ("play", 1080, 1920)):
        slices, _ = build(w, h, tag)
        contact_sheet(slices, tag)
        print(f"{tag}: {len(slices)} slices at {w}x{h}")
    print("done")


if __name__ == "__main__":
    main()
