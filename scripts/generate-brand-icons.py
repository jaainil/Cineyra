#!/usr/bin/env python3
"""Regenerate Cineyra app icons from the geometry in assets/brand/*.svg.

Outputs (see Expo SDK 58 splash/icon docs):
  assets/images/icon.png                        1024 opaque, fills the square
  assets/images/android-icon-foreground.png     1024 transparent (66% safe zone)
  assets/images/android-icon-monochrome.png     1024 transparent, white
  assets/images/android-icon-background.png     1024 ink gradient (not a guide/template)
  assets/images/splash-icon.png                 1024 transparent
  assets/images/favicon.png                     512

Run: python3 scripts/generate-brand-icons.py
"""
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "images"

INK = (8, 8, 11)
INK_TOP = (27, 27, 34)
DISC_ON_DARK = (16, 16, 24)       # interior disc over the ink background
DISC_FOREGROUND = (22, 22, 31)    # interior disc over adaptive-icon backgroundColor
DOT = (5, 5, 7)
GOLD_STOPS = [(0.0, (255, 216, 122)), (0.55, (233, 182, 76)), (1.0, (185, 138, 46))]

DOT_CENTERS = [
    (512, 342), (659, 427), (659, 597), (512, 682), (365, 597), (365, 427),
]


def gold(size: int) -> np.ndarray:
    """Diagonal gold gradient as an RGB float array."""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    t = np.clip((xx + yy) / (2 * size), 0, 1)
    img = np.zeros((size, size, 3), dtype=np.float32)
    for (t0, c0), (t1, c1) in zip(GOLD_STOPS, GOLD_STOPS[1:]):
        m = (t >= t0) & (t <= t1)
        f = ((t - t0) / (t1 - t0))[..., None]
        img[m] = (np.array(c0) * (1 - f) + np.array(c1) * f)[m]
    img[t < GOLD_STOPS[0][0]] = GOLD_STOPS[0][1]
    img[t > GOLD_STOPS[-1][0]] = GOLD_STOPS[-1][1]
    return img


def ink_gradient(size: int) -> np.ndarray:
    """Radial ink gradient (light at 32%/16%) matching icon.svg."""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    dx = (xx - 0.32 * size) / size
    dy = (yy - 0.16 * size) / size
    r = np.clip(np.sqrt(dx * dx + dy * dy), 0, 1)
    top = np.array(INK_TOP, dtype=np.float32)
    bot = np.array(INK, dtype=np.float32)
    return top[None, None, :] * (1 - r[..., None]) + bot[None, None, :] * r[..., None]


def paste_masked(base: Image.Image, layer: Image.Image, mask: Image.Image, dx=0, dy=0):
    base.paste(layer, (dx, dy), mask)


def draw_mark(size: int, scale: float, disc, dot_color, monochrome=False) -> Image.Image:
    """Film-reel mark on a transparent 1024 canvas, grouped like the SVGs."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    grad = gold(size)
    white = np.full((size, size, 3), 255, dtype=np.float32)

    def gold_at(box):
        x0, y0, x1, y1 = [int(v) for v in box]
        return Image.fromarray(grad[y0:y1, x0:x1].clip(0, 255).astype(np.uint8), "RGB").convert("RGBA")

    def white_at(box):
        x0, y0, x1, y1 = [int(v) for v in box]
        return Image.fromarray(white[y0:y1, x0:x1].clip(0, 255).astype(np.uint8), "RGB").convert("RGBA")

    cx = cy = size / 2
    s = scale
    ring_r, ring_w = 290 * s, 66 * s
    # interior disc (so the near-black perforations read on any background)
    disc_r = (290 - 33) * s
    if disc is not None:
        draw.ellipse([cx - disc_r, cy - disc_r, cx + disc_r, cy + disc_r],
                     fill=disc + (255,))
    # perforations
    for (px, py) in DOT_CENTERS:
        x = cx + (px - 512) * s
        y = cy + (py - 512) * s
        r = 64 * s
        draw.ellipse([x - r, y - r, x + r, y + r], fill=dot_color + (255,))
    # gold ring (stroked circle) via mask
    ring = Image.new("L", (size, size), 0)
    rd = ImageDraw.Draw(ring)
    rd.ellipse([cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r], outline=255, width=int(ring_w))
    src = white_at((0, 0, size, size)) if monochrome else Image.fromarray(grad.clip(0, 255).astype(np.uint8), "RGB").convert("RGBA")
    canvas.paste(src, (0, 0), ring)
    # gold hub
    hub_r = 72 * s
    hub = Image.new("L", (size, size), 0)
    hd = ImageDraw.Draw(hub)
    hd.ellipse([cx - hub_r, cy - hub_r, cx + hub_r, cy + hub_r], fill=255)
    canvas.paste(src, (0, 0), hub)
    return canvas


def main():
    OUT.mkdir(parents=True, exist_ok=True)

    # --- main icon: opaque ink background + full-size mark ---
    size = 1024
    bg = Image.fromarray(ink_gradient(size).clip(0, 255).astype(np.uint8), "RGB").convert("RGBA")
    icon = bg.copy()
    icon.alpha_composite(draw_mark(size, 1.0, DISC_ON_DARK, DOT))
    icon.convert("RGB").save(OUT / "icon.png")

    # --- android adaptive foreground: 62% group, transparent ---
    fg = draw_mark(size, 0.62, DISC_FOREGROUND, INK)
    fg.save(OUT / "android-icon-foreground.png")

    # --- android adaptive background: ink gradient (replaces template guide image) ---
    Image.fromarray(ink_gradient(size).clip(0, 255).astype(np.uint8), "RGB").save(
        OUT / "android-icon-background.png")

    # --- android monochrome (themed icons): white ring, hub and perforations ---
    mono = draw_mark(size, 0.62, None, (255, 255, 255), monochrome=True)
    mono.save(OUT / "android-icon-monochrome.png")

    # --- splash: transparent, mark centred ---
    splash = draw_mark(size, 0.72, DISC_ON_DARK, DOT)
    splash.save(OUT / "splash-icon.png")

    # --- favicon ---
    icon.resize((512, 512), Image.LANCZOS).convert("RGB").save(OUT / "favicon.png")

    for name in ["icon.png", "android-icon-foreground.png", "android-icon-monochrome.png",
                 "android-icon-background.png", "splash-icon.png", "favicon.png"]:
        im = Image.open(OUT / name)
        print(f"{name}: {im.size} {im.mode}")


if __name__ == "__main__":
    main()
