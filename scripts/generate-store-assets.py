#!/usr/bin/env python3
"""Cineyra store screenshots: one panoramic 7-slot canvas, sliced per store.

The phone screens are real captures of the app (store-assets/captures/, see
scripts/store-capture/README.md). Everything around them is drawn here. Copy and
layout follow store-assets/SCREENSHOT-BRIEF.md.

  npm run store:assets

Outputs
  store-assets/apple/iphone/mockups/01..07-*.png        1320x2868
  store-assets/apple/iphone/panorama-9240x2868.png
  store-assets/play/mockups/01..07-*.png                1080x1920
  store-assets/play/panorama-7560x1920.png
  store-assets/play/feature-graphic-1024x500.png
  store-assets/preview/{iphone,play}-contact-sheet.png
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


def prop_moon(size: int) -> Image.Image:
    img, d, u = _base(size)
    c = 200 * u
    r = 120 * u
    d.ellipse([c - r, c - r, c + r, c + r], fill=rgba(GOLD))
    d.ellipse([c - r + 54 * u, c - r - 16 * u, c + r + 54 * u, c + r - 16 * u], fill=(0, 0, 0, 0))
    d.arc([c - r + 8 * u, c - r + 8 * u, c + r - 8 * u, c + r - 8 * u], 118, 250,
          fill=rgba(GOLD_BRIGHT, 160), width=int(6 * u))
    return img


def prop_spotlight(size: int) -> Image.Image:
    img, d, u = _base(size)
    d.polygon([(120 * u, 62 * u), (280 * u, 62 * u), (368 * u, 360 * u), (32 * u, 360 * u)],
              fill=rgba(GOLD, 34))
    d.polygon([(148 * u, 62 * u), (252 * u, 62 * u), (306 * u, 340 * u), (94 * u, 340 * u)],
              fill=rgba(GOLD_BRIGHT, 22))
    d.rounded_rectangle([128 * u, 32 * u, 272 * u, 92 * u], radius=22 * u, fill=rgba(GOLD_DEEP))
    d.rounded_rectangle([146 * u, 44 * u, 254 * u, 80 * u], radius=16 * u, fill=rgba(GOLD_BRIGHT))
    d.ellipse([170 * u, 50 * u, 230 * u, 74 * u], fill=rgba((255, 250, 232), 190))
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
    "moon": prop_moon,
    "spotlight": prop_spotlight,
}


# ---------------------------------------------------------------------------
# Real app screens
# ---------------------------------------------------------------------------

CAPTURES = OUT / "captures"
STATUS_H, TABS_TOP, PILL_TOP = 74, 2126, 2340  # pixel rows in a 1080x2400 capture


def status_bar(screen: Image.Image, ios: bool) -> None:
    """Replace the emulator's clock and icons with a clean 9:41 bar."""
    d = ImageDraw.Draw(screen)
    d.rectangle([0, 0, 1080, STATUS_H - 1], fill=screen.getpixel((4, STATUS_H + 2)))
    y = 40
    d.text((70 if ios else 48, y), "9:41", font=sans(38, "bold"), fill=CREAM, anchor="lm")
    for i in range(4):
        d.rounded_rectangle([866 + i * 16, y + 14 - (i + 1) * 7, 876 + i * 16, y + 14], radius=2, fill=CREAM)
    d.rounded_rectangle([950, y - 15, 1010, y + 15], radius=8, outline=CREAM, width=3)
    d.rounded_rectangle([956, y - 9, 1000, y + 9], radius=4, fill=CREAM)
    if ios:
        d.rounded_rectangle([390, 10, 690, 68], radius=29, fill=(0, 0, 0))


def load_screen(name: str, ios: bool) -> Image.Image:
    shot = Image.open(CAPTURES / f"{name}.png").convert("RGB")
    assert shot.size == (1080, 2400), f"{name}: capture on a 1080x2400 device"
    if ios:
        # No Android navigation bar or gesture pill on the App Store (guideline 2.3.10).
        has_tabs = name in {"home", "library", "profile", "reel", "discover"}
        cut = TABS_TOP if has_tabs else PILL_TOP - 20
        screen = Image.new("RGB", (1080, 2280), shot.getpixel((4, cut - 4)))
        screen.paste(shot.crop((0, 0, 1080, cut)), (0, 0))
    else:
        screen = shot
    status_bar(screen, ios)
    return screen


def phone(name: str, width: int, ios: bool) -> Image.Image:
    bezel = max(8, width // 46)
    screen = load_screen(name, ios)
    sw = width - 2 * bezel
    sh = round(screen.height * sw / screen.width)
    screen = screen.resize((sw, sh), Image.Resampling.LANCZOS)
    img = Image.new("RGBA", (width + 8, sh + 2 * bezel), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    radius = int(width * 0.13)
    for bx, by, bh in ((0, 0.18, 0.05), (0, 0.25, 0.09), (width + 2, 0.22, 0.12)):
        d.rounded_rectangle([bx, img.height * by, bx + 6, img.height * (by + bh)], radius=3, fill=(92, 80, 62, 255))
    d.rounded_rectangle([4, 0, width + 3, img.height - 1], radius=radius, fill=(126, 108, 78, 255))
    d.rounded_rectangle([7, 3, width, img.height - 4], radius=radius - 3, fill=(10, 10, 12, 255))
    mask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, sw - 1, sh - 1], radius=radius - bezel, fill=255)
    img.paste(screen, (4 + bezel, bezel), mask)
    return img


# ---------------------------------------------------------------------------
# Background: one continuous film strip
# ---------------------------------------------------------------------------

# (x in slots, y as a fraction of height)
RIBBON = [(-0.3, 0.33), (0.45, 0.40), (1.0, 0.60), (1.6, 0.74), (2.45, 0.34), (3.0, 0.40),
          (3.6, 0.62), (4.35, 0.76), (5.0, 0.50), (5.55, 0.38), (6.25, 0.62), (7.3, 0.46)]


def spline(points: list[tuple[float, float]], samples: int = 90) -> list[tuple[float, float]]:
    out = []
    for i in range(len(points) - 1):
        p0, p1 = points[max(0, i - 1)], points[i]
        p2, p3 = points[i + 1], points[min(len(points) - 1, i + 2)]
        for s in range(samples):
            t = s / samples
            out.append(tuple(
                0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t
                       + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t ** 3) for k in (0, 1)))
    return out + [points[-1]]


def draw_ribbon(master: Image.Image, W: int, H: int) -> None:
    path = spline([(x * W, y * H) for x, y in RIBBON])
    normals = []
    for i in range(len(path)):
        a, b = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dy) or 1
        normals.append((-dy / length, dx / length))
    half = W * 0.17

    def edge(offset: float) -> list[tuple[float, float]]:
        return [(x + nx * offset, y + ny * offset) for (x, y), (nx, ny) in zip(path, normals)]

    def band(a: float, b: float) -> list[tuple[float, float]]:
        return edge(a) + edge(b)[::-1]

    layer = Image.new("RGBA", master.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).polygon([(x + W * 0.02, y + W * 0.07) for x, y in band(-half, half)], fill=(0, 0, 0, 170))
    master.alpha_composite(layer.filter(ImageFilter.GaussianBlur(W // 30)))
    d = ImageDraw.Draw(master, "RGBA")
    d.polygon(band(-half, half), fill=(58, 43, 25, 255))
    d.polygon(band(-half * 0.62, half * 0.62), fill=(36, 28, 20, 255))
    d.polygon(band(-half * 0.62, -half * 0.20), fill=(255, 222, 160, 12))
    for offset, colour, width in ((-half, GOLD_BRIGHT, 0.010), (half, GOLD_DEEP, 0.013),
                                  (-half * 0.62, GOLD_DEEP, 0.003), (half * 0.62, GOLD_DEEP, 0.003)):
        d.line(edge(offset), fill=rgba(colour), width=max(2, int(W * width)), joint="curve")
    # Sprocket holes, evenly spaced by distance travelled.
    travelled, gap = 0.0, W * 0.085
    for i in range(1, len(path)):
        travelled += math.dist(path[i - 1], path[i])
        if travelled < gap:
            continue
        travelled = 0.0
        (x, y), (nx, ny) = path[i], normals[i]
        tx, ty = ny, -nx
        for side in (-0.81, 0.81):
            cx, cy = x + nx * half * side, y + ny * half * side
            hl, hh = W * 0.018, half * 0.09
            d.polygon([(cx + tx * a * hl + nx * b * hh, cy + ty * a * hl + ny * b * hh)
                       for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], fill=rgba(GOLD, 215))


def background(W: int, H: int) -> Image.Image:
    master = linear_gradient(W * 7, H, (24, 21, 19), (9, 9, 10)).convert("RGBA")
    for i in range(7):
        add_glow(master, int((i + 0.5) * W), int(H * 0.56), int(W * 1.5), GOLD_DEEP, 58)
    draw_ribbon(master, W, H)
    return master


# ---------------------------------------------------------------------------
# Widgets (drawn at 1320-wide units, then scaled)
# ---------------------------------------------------------------------------

def card(w: int, h: int, gold: bool = False, radius: int = 44) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, "RGBA")
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=radius, fill=rgba(GOLD if gold else (31, 28, 30)),
                        outline=rgba(GOLD_BRIGHT), width=4)
    return img, d


def tick(d: ImageDraw.ImageDraw, x: int, y: int, r: int = 36) -> None:
    d.ellipse([x - r, y - r, x + r, y + r], fill=rgba(GREEN))
    d.line([(x - r * 0.45, y), (x - r * 0.1, y + r * 0.36), (x + r * 0.48, y - r * 0.34)], fill=rgba(INK), width=10,
           joint="curve")


def poster(movie: str, w: int = 100, h: int = 140) -> Image.Image:
    """A poster lifted from the library capture, so widgets match the screen."""
    boxes = {"long": ("library", (53, 728, 357, 1080)), "monsoon": ("library", (389, 728, 693, 1080)),
             "bus": ("discover", (53, 1592, 357, 1944)), "hill": ("calendar", (67, 2029, 172, 2150))}
    name, box = boxes[movie]
    art = load_screen(name, False).crop(box).resize((w, h), Image.Resampling.LANCZOS)
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], radius=16, fill=255)
    art = art.convert("RGBA")
    art.putalpha(mask)
    return art


def w_pill(text: str, gold: bool = False, check: bool = False) -> Image.Image:
    f = sans(52, "xb")
    tw = int(f.getlength(text))
    img, d = card(tw + 96 + (100 if check else 0), 132, gold, 66)
    d.text((48 + (100 if check else 0), 66), text, font=f, fill=rgba(INK if gold else CREAM), anchor="lm")
    if check:
        tick(d, 78, 66)
    return img


def w_note(title: str, sub: str, movie: str | None = None) -> Image.Image:
    tf, sf = sans(50, "xb"), sans(40, "semi")
    left = 172 if movie else 156
    img, d = card(int(max(tf.getlength(title), sf.getlength(sub))) + left + 52, 188)
    if movie:
        img.alpha_composite(poster(movie), (36, 24))
    else:
        tick(d, 84, 94, 44)
    d.text((left, 66), title, font=tf, fill=rgba(CREAM), anchor="lm")
    d.text((left, 128), sub, font=sf, fill=rgba(GOLD), anchor="lm")
    return img


def w_before_after(before: str, after: str) -> Image.Image:
    img, d = card(600, 300)
    d.text((48, 66), before, font=sans(46, "semi"), fill=rgba(MUTED), anchor="lm")
    d.line([(48, 118), (552, 118)], fill=rgba(CREAM, 45), width=3)
    d.line([(78, 138), (78, 170), (62, 154)], fill=rgba(GOLD), width=7)
    d.line([(78, 170), (94, 154)], fill=rgba(GOLD), width=7)
    d.rounded_rectangle([30, 184, 570, 274], radius=28, fill=rgba(GOLD))
    d.text((300, 229), after, font=sans(48, "xb"), fill=rgba(INK), anchor="mm")
    return img


def w_bars(title: str, rows: list[tuple[str, int]]) -> Image.Image:
    img, d = card(560, 130 + 92 * len(rows))
    d.text((44, 66), title, font=serif(62), fill=rgba(CREAM), anchor="lm")
    for i, (label, value) in enumerate(rows):
        y = 140 + i * 92
        d.text((44, y), label, font=sans(40, "bold"), fill=rgba(CREAM), anchor="lm")
        d.text((516, y), str(value), font=sans(40, "xb"), fill=rgba(GOLD), anchor="rm")
        d.rounded_rectangle([44, y + 32, 516, y + 48], radius=8, fill=rgba(CREAM, 35))
        d.rounded_rectangle([44, y + 32, 44 + int(472 * value / 100), y + 48], radius=8, fill=rgba(GOLD))
    return img


def w_big(value: str, label: str, gold: bool = True) -> Image.Image:
    vf, lf = serif(128), sans(40, "xb")
    img, d = card(int(max(vf.getlength(value), lf.getlength(label))) + 96, 236, gold)
    ink = INK if gold else CREAM
    d.text((img.width / 2, 96), value, font=vf, fill=rgba(ink), anchor="mm")
    d.text((img.width / 2, 184), label, font=lf, fill=rgba(ink), anchor="mm")
    return img


def w_bubble(name: str, text: str) -> Image.Image:
    f = sans(48, "bold")
    img = Image.new("RGBA", (int(max(f.getlength(text), 200)) + 200, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, "RGBA")
    d.polygon([(60, 150), (16, 222), (150, 176)], fill=rgba(CREAM))
    d.rounded_rectangle([0, 0, img.width - 1, 184], radius=60, fill=rgba(CREAM))
    d.ellipse([34, 36, 146, 148], fill=rgba((58, 47, 41)))
    d.text((90, 92), name[0], font=serif(68), fill=rgba(GOLD_BRIGHT), anchor="mm")
    d.text((170, 62), name, font=sans(36, "semi"), fill=rgba((112, 92, 70)), anchor="lm")
    d.text((170, 122), text, font=f, fill=rgba(INK), anchor="lm")
    return img


def w_toggle(text: str, on: bool) -> Image.Image:
    f = sans(48, "xb")
    img, d = card(int(f.getlength(text)) + 260, 140, radius=70)
    d.text((48, 70), text, font=f, fill=rgba(CREAM), anchor="lm")
    x = img.width - 180
    d.rounded_rectangle([x, 30, x + 144, 110], radius=40, fill=rgba(GOLD if on else (84, 76, 72)))
    knob = x + (104 if on else 40)
    d.ellipse([knob - 32, 38, knob + 32, 102], fill=rgba(INK if on else CREAM))
    return img


def w_price(value: str, label: str) -> Image.Image:
    img = Image.new("RGBA", (500, 250), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, "RGBA")
    d.polygon([(0, 125), (112, 0), (499, 0), (499, 249), (112, 249)], fill=rgba(GOLD))
    d.ellipse([78, 100, 128, 150], fill=rgba(INK))
    d.text((306, 100), value, font=sans(116, "xb"), fill=rgba(INK), anchor="mm")
    d.text((306, 196), label, font=sans(42, "xb"), fill=rgba(INK), anchor="mm")
    return img


# ---------------------------------------------------------------------------
# Decorations
# ---------------------------------------------------------------------------

def extrude(img: Image.Image, depth: int) -> Image.Image:
    """Give a flat prop a solid side so it reads as a 3D object."""
    alpha = img.getchannel("A").point(lambda v: 255 if v > 120 else 0)
    side = Image.new("RGBA", img.size, (104, 76, 38, 255))
    side.putalpha(alpha)
    out = Image.new("RGBA", (img.width + depth, img.height + depth), (0, 0, 0, 0))
    for i in range(depth, 0, -2):
        out.alpha_composite(side, (i, i))
    out.alpha_composite(img, (0, 0))
    return out


# ---------------------------------------------------------------------------
# Slots
# ---------------------------------------------------------------------------

# phone: (width, centre x, top, angle). widgets: (builder, args, x, y) with x/y the
# widget centre as a fraction of one slot. props: (name, x, y, size, angle); an x
# near 0 or 1 makes the prop bridge two screenshots.
SLOTS = [
    dict(stem="01-movie-tv-diary", eyebrow="FOR FILM & TV LOVERS",
         lines=["Movie lovers, track", "everything you *watch*"], screen="home", phone=(0.76, 0.50, 0.245, 0),
         widgets=[(w_note, ("Watched", "Rated 10/10", "long"), 0.29, 0.43),
                  (w_pill, ("Films + shows", True), 0.73, 0.712),
                  (w_pill, ("Watchlist saved", False, True), 0.35, 0.855)],
         props=[("clapper", 0.90, 0.245, 0.24, 12), ("reel", 1.0, 0.86, 0.27, -10)]),
    dict(stem="02-watched-it-logged", eyebrow="YOUR DIARY, DONE",
         lines=["One rating in.", "Full *diary* out."], screen="library", phone=(0.76, 0.52, 0.245, -6),
         widgets=[(w_before_after, ("Watched", "Logged · 10/10"), 0.28, 0.43),
                  (w_note, ("Saved", "Monsoon Letters"), 0.67, 0.765),
                  (w_pill, ("Favourite", True), 0.76, 0.30)],
         props=[("ticket", 0.07, 0.80, 0.27, -14)]),
    dict(stem="03-taste-dna", eyebrow="TASTE DNA",
         lines=["This is your", "movie *DNA*"], screen="profile", phone=(0.83, 0.50, 0.225, 0),
         widgets=[(w_big, ("82%", "TASTE LEARNED"), 0.78, 0.335),
                  (w_bars, ("Genres", [("Drama", 92), ("Thriller", 81), ("Sci-Fi", 70)]), 0.26, 0.535),
                  (w_pill, ("Tense fan", True), 0.77, 0.865)],
         props=[("helix", 0.085, 0.30, 0.27, -8), ("star", 0.93, 0.60, 0.15, 10)]),
    dict(stem="04-mood-match", eyebrow="MOOD MATCH",
         lines=["Pick a mood.", "Get a *film.*"], screen="mood", phone=(0.79, 0.47, 0.265, 5),
         widgets=[(w_bubble, ("Zoya", "What tonight?"), 0.68, 0.335),
                  (w_toggle, ("Tense", True), 0.73, 0.56),
                  (w_note, ("Night Bus", "Tonight's pick", "bus"), 0.36, 0.815)],
         props=[("popcorn", 0.05, 0.62, 0.25, -10), ("moon", 0.93, 0.76, 0.18, 0)]),
    dict(stem="05-never-miss-premiere", eyebrow="RELEASE CALENDAR",
         lines=["See what drops", "in your *country*"], screen="calendar", phone=(0.76, 0.52, 0.245, 0),
         widgets=[(w_note, ("Hill Town", "4 days", "hill"), 0.33, 0.325),
                  (w_big, ("12", "THIS MONTH"), 0.81, 0.565),
                  (w_toggle, ("Remind me", True), 0.34, 0.845)],
         props=[("calendar", 0.93, 0.305, 0.22, 10), ("megaphone", 0.07, 0.69, 0.24, -12)]),
    dict(stem="06-reviews-say-it-straight", eyebrow="REAL VERDICTS",
         lines=["*Bakwaas* or", "*Perfection?* Know fast."], screen="reel", phone=(0.77, 0.47, 0.255, -4),
         widgets=[(w_bubble, ("Meera", "Loved the ending!"), 0.62, 0.36),
                  (w_pill, ("Perfection", True, True), 0.72, 0.655),
                  (w_pill, ("48 likes", False), 0.24, 0.825)],
         props=[("laurel", 0.91, 0.82, 0.25, 8), ("star", 0.07, 0.56, 0.16, -10)]),
    dict(stem="07-free-no-ads-offline", eyebrow="ALL OF IT, FREE",
         lines=["No ads. No", "subscriptions. *Free.*"], screen="discover", phone=(0.76, 0.50, 0.265, 0),
         widgets=[(w_price, ("₹0", "FOREVER FREE"), 0.73, 0.415),
                  (w_toggle, ("Ads", False), 0.24, 0.555),
                  (w_pill, ("Offline catalogue", False, True), 0.56, 0.855)],
         props=[("ticket", 0.90, 0.69, 0.23, 14), ("reel", 0.07, 0.83, 0.24, 8)]),
]


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------

def headline(master: Image.Image, x0: int, spec: dict, W: int, H: int) -> None:
    d = ImageDraw.Draw(master)
    scale = W / 1320
    ef = sans(int(36 * scale), "xb")
    spacing = 8 * scale
    y = int(H * 0.042)
    x = x0 + (W - sum(ef.getlength(c) + spacing for c in spec["eyebrow"])) / 2
    for char in spec["eyebrow"]:
        d.text((x, y), char, font=ef, fill=rgba(GOLD))
        x += ef.getlength(char) + spacing

    def runs(line: str, size: int):
        # *word* is set in gold italic.
        for i, word in enumerate(line.split()):
            accent = word.startswith("*")
            yield (" " if i else ""), word.strip("*"), (serif_it(size) if accent else serif(size)), \
                (GOLD_BRIGHT if accent else CREAM)

    def width(line: str, size: int) -> float:
        return sum(f.getlength(space + word) for space, word, f, _ in runs(line, size))

    size = int(178 * scale)
    while max(width(line, size) for line in spec["lines"]) > W - 140 * scale:
        size -= 2
    y += int(80 * scale)
    for line in spec["lines"]:
        x = x0 + (W - width(line, size)) / 2
        for space, word, f, colour in runs(line, size):
            x += f.getlength(space)
            d.text((x, y), word, font=f, fill=rgba(colour))
            x += f.getlength(word)
        y += int(size * 1.03)


def build(W: int, H: int, ios: bool) -> list[Image.Image]:
    master = background(W, H)
    scale = W / 1320
    for i, spec in enumerate(SLOTS):
        ratio, cx, top, angle = spec["phone"]
        if not ios:
            ratio *= 0.93  # 9:16 is shorter than 19.5:9
            top += 0.05
        device = phone(spec["screen"], int(W * ratio), ios)
        place(master, device, int(i * W + cx * W), int(top * H + device.height / 2), angle,
              shadow=True, shadow_alpha=190)
    # Widgets and props go on last so nothing is hidden behind a neighbouring phone.
    for i, spec in enumerate(SLOTS):
        for name, px, py, size, angle in spec["props"]:
            prop = extrude(PROPS[name](int(size * W)), max(6, int(22 * scale)))
            place(master, prop, int((i + px) * W), int((py + (0.035 if not ios and py < 0.4 else 0)) * H), angle, shadow=True, shadow_alpha=150)
        for n, (builder, args, wx, wy) in enumerate(spec["widgets"]):
            widget = builder(*args)
            widget = widget.resize((round(widget.width * scale), round(widget.height * scale)), Image.Resampling.LANCZOS)
            half = widget.width / 2 + 24 * scale
            x = min(max(wx * W, half), W - half)  # never cut by the slice edge
            place(master, widget, int(i * W + x), int(wy * H), (-3, 2.5, -2)[n], shadow=True, shadow_alpha=190)
        headline(master, i * W, spec, W, H)

    base = OUT / ("apple/iphone" if ios else "play")
    out = base / "mockups"
    out.mkdir(parents=True, exist_ok=True)
    for stale in out.glob("*.png"):
        stale.unlink()
    slices = []
    for i, spec in enumerate(SLOTS):
        image = master.crop((i * W, 0, (i + 1) * W, H)).convert("RGB")
        image.save(out / f"{spec['stem']}.png", optimize=True)
        slices.append(image)
    master.convert("RGB").save(base / f"panorama-{W * 7}x{H}.png", optimize=True)
    return slices


def contact_sheet(slices: list[Image.Image], tag: str) -> None:
    pw = 330
    ph = round(slices[0].height * pw / slices[0].width)
    sheet = Image.new("RGB", (pw * 7 + 12 * 8, ph + 24), (70, 70, 74))
    for i, image in enumerate(slices):
        sheet.paste(image.resize((pw, ph), Image.Resampling.LANCZOS), (12 + i * (pw + 12), 12))
    out = OUT / "preview"
    out.mkdir(parents=True, exist_ok=True)
    sheet.save(out / f"{tag}-contact-sheet.png", optimize=True)


def feature_graphic() -> None:
    W, H = 1024, 500
    img = linear_gradient(W, H, (24, 21, 19), (9, 9, 10)).convert("RGBA")
    add_glow(img, 800, 250, 800, GOLD_DEEP, 80)
    for name, width, x, y, angle in (("library", 230, 690, 380, -8), ("home", 250, 880, 350, 6)):
        place(img, phone(name, width, False), x, y, angle, shadow=True, shadow_alpha=190)
    d = ImageDraw.Draw(img)
    d.text((60, 86), "Cineyra", font=serif(116), fill=rgba(CREAM))
    d.text((60, 238), "Your film & TV", font=serif(70), fill=rgba(CREAM))
    d.text((60, 316), "diary.", font=serif_it(70), fill=rgba(GOLD_BRIGHT))
    img.convert("RGB").save(OUT / "play/feature-graphic-1024x500.png", optimize=True)


def main() -> None:
    for tag, w, h, ios in (("iphone", 1320, 2868, True), ("play", 1080, 1920, False)):
        contact_sheet(build(w, h, ios), tag)
        print(f"{tag}: 7 screenshots at {w}x{h}")
    feature_graphic()
    print("feature graphic 1024x500")


if __name__ == "__main__":
    main()
