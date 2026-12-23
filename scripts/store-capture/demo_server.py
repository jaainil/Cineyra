#!/usr/bin/env python3
"""Local demo backend for store screenshot captures.

Serves a fictional catalogue (with generated posters) and one demo account, so
the real app can be photographed with full screens without touching production
data or using anyone's film artwork. Listens on 127.0.0.1:8787 only.

  python3 scripts/store-capture/demo_server.py
"""
from __future__ import annotations

import datetime as dt
import io
import json
import math
import random
import re
from concurrent.futures import ProcessPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
FONTS = ROOT / "node_modules/@expo-google-fonts"
SERIF = FONTS / "instrument-serif/400Regular/InstrumentSerif_400Regular.ttf"

TODAY = dt.date.today()
NOW = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)


def day(offset: int) -> str:
    return (TODAY + dt.timedelta(days=offset)).isoformat()


def stamp(hours_ago: int) -> str:
    return (NOW - dt.timedelta(hours=hours_ago)).isoformat().replace("+00:00", "Z")


# ---------------------------------------------------------------------------
# Catalogue: (title, kind, release offset in days, score, genre ids, art, sky, ground, accent)
# ---------------------------------------------------------------------------

RAW = [
    ("The Long Take", "movie", -12, 8.6, [18, 53], "road", (232, 150, 80), (32, 18, 24), (255, 219, 160)),
    ("Paper Moon Hotel", "movie", -30, 7.9, [18, 10749], "moon", (58, 76, 140), (12, 14, 34), (244, 232, 204)),
    ("Monsoon Letters", "movie", -45, 8.3, [10749, 18], "rain", (52, 128, 120), (10, 30, 32), (214, 244, 226)),
    ("The Quiet Hour", "movie", 3, 0.0, [53, 9648], "window", (60, 48, 78), (14, 10, 18), (240, 190, 110)),
    ("Night Bus", "movie", -5, 7.4, [35, 12], "bus", (34, 46, 92), (8, 10, 22), (255, 196, 74)),
    ("Saltwater", "movie", -80, 8.1, [18, 12], "sea", (240, 140, 110), (18, 46, 72), (255, 226, 190)),
    ("Amber Station", "movie", 2, 0.0, [878, 18], "planet", (182, 98, 48), (24, 12, 20), (255, 210, 140)),
    ("The Glass Orchard", "movie", -100, 7.7, [14, 18], "trees", (110, 140, 96), (16, 28, 20), (232, 240, 190)),
    ("Ninth Ferry", "movie", 5, 0.0, [9648, 53], "sea", (92, 108, 128), (12, 18, 28), (214, 224, 236)),
    ("Neon Bazaar", "movie", -20, 8.0, [28, 80], "city", (150, 40, 110), (18, 8, 30), (80, 228, 224)),
    ("Winter Atlas", "movie", -60, 7.5, [12, 18], "peaks", (150, 176, 206), (26, 38, 60), (250, 250, 255)),
    ("Lantern Road", "movie", -8, 8.4, [16, 10751], "lanterns", (44, 30, 74), (14, 8, 24), (255, 160, 64)),
    ("Second Sunrise", "movie", 7, 0.0, [878, 28], "moon", (226, 90, 60), (40, 10, 24), (255, 214, 120)),
    ("Copper Sky", "movie", -150, 7.2, [37, 18], "peaks", (196, 112, 70), (44, 18, 16), (255, 204, 150)),
    ("The Understudy", "movie", 12, 0.0, [35, 18], "window", (124, 34, 40), (22, 8, 10), (250, 214, 170)),
    ("Hill Town", "tv", 4, 8.5, [18, 9648], "trees", (78, 100, 122), (14, 20, 26), (240, 204, 130)),
    ("Last Show", "tv", 6, 8.0, [35, 18], "lanterns", (110, 42, 52), (18, 8, 12), (255, 208, 120)),
    ("Harbour Lights", "tv", 8, 7.8, [80, 18], "city", (30, 82, 108), (8, 16, 26), (255, 188, 96)),
    ("Small Hours", "tv", -3, 8.2, [53, 18], "road", (86, 66, 128), (16, 10, 26), (238, 196, 255)),
    ("Blue Hour Diner", "movie", -170, 7.8, [18, 35], "window", (40, 84, 140), (8, 16, 34), (255, 176, 120)),
    ("Kite Season", "movie", -190, 8.2, [10751, 18], "lanterns", (72, 150, 170), (18, 40, 58), (255, 122, 92)),
    ("Marigold Lane", "movie", -210, 8.0, [10749, 35], "trees", (236, 156, 64), (66, 28, 20), (255, 236, 170)),
    ("Far Signal", "movie", -240, 7.6, [878, 53], "planet", (54, 110, 128), (8, 16, 30), (180, 240, 224)),
    ("Two Umbrellas", "movie", -260, 8.1, [10749, 18], "rain", (128, 60, 100), (28, 10, 30), (255, 190, 200)),
    ("Rooftop Cinema", "movie", -280, 8.5, [35, 10749], "city", (222, 104, 88), (40, 14, 36), (255, 220, 140)),
    ("Harvest Moon", "movie", -9, 8.7, [18, 14], "moon", (170, 74, 40), (32, 12, 16), (255, 206, 128)),
    ("North Of Monday", "movie", -330, 7.9, [12, 35], "peaks", (120, 104, 190), (28, 20, 56), (255, 214, 220)),
    ("Tide Table", "movie", -360, 7.7, [9648, 18], "sea", (70, 150, 150), (10, 34, 48), (255, 240, 200)),
    ("Ghat Road", "movie", -390, 8.0, [53, 80], "road", (196, 70, 70), (30, 10, 20), (255, 196, 150)),
    ("Paper Boats", "movie", 4, 0.0, [10751, 18], "sea", (96, 120, 190), (16, 22, 52), (255, 226, 170)),
    ("The Last Reel", "movie", 4, 0.0, [18, 35], "window", (120, 60, 44), (24, 10, 12), (255, 206, 130)),
]

GENRES = [(28, "Action"), (12, "Adventure"), (16, "Animation"), (35, "Comedy"), (80, "Crime"), (18, "Drama"),
          (10751, "Family"), (14, "Fantasy"), (9648, "Mystery"), (10749, "Romance"), (878, "Sci-Fi"),
          (53, "Thriller"), (37, "Western")]

OVERVIEW = ("One long night, one stubborn promise, and a town that remembers everything. "
            "A patient, tense story that earns every minute.")

CATALOG = []
for index, (title, kind, offset, score, genre_ids, *_art) in enumerate(RAW):
    movie_id = 9000 + index
    CATALOG.append({
        "id": movie_id, "mediaType": kind, "title": title, "overview": OVERVIEW,
        "posterPath": f"/v2/p{movie_id}.jpg", "backdropPath": f"/v3/b{movie_id}.jpg",
        "releaseDate": day(offset), "voteAverage": score, "voteCount": 0 if score == 0 else 900 + index * 37,
        "genreIds": genre_ids, "originalLanguage": "hi" if index % 3 == 2 else "en", "originCountry": ["IN"],
        "popularity": 500 - index * 7,
    })
BY_TITLE = {m["title"]: m for m in CATALOG}
BY_ID = {m["id"]: m for m in CATALOG}
FILMS = [m for m in CATALOG if m["mediaType"] == "movie"]
RELEASED = [m for m in FILMS if m["releaseDate"] <= TODAY.isoformat()]
UPCOMING = [m for m in FILMS if m["releaseDate"] > TODAY.isoformat()]


def pick(*titles: str) -> list[dict]:
    return [BY_TITLE[t] for t in titles]


# ---------------------------------------------------------------------------
# Artwork
# ---------------------------------------------------------------------------

def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def scene(w: int, h: int, art: str, sky, ground, accent, seed: int) -> Image.Image:
    rnd = random.Random(seed)
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        d.line([(0, y), (w, y)], fill=mix(sky, ground, min(1.0, t * 1.25) ** 1.3))
    glow = Image.new("L", (w, h), 0)
    gd = ImageDraw.Draw(glow)
    s = min(w, h)
    gx, gy = w * rnd.uniform(0.35, 0.68), h * 0.36
    gd.ellipse([gx - s * 0.36, gy - s * 0.36, gx + s * 0.36, gy + s * 0.36], fill=150)
    img.paste(Image.new("RGB", (w, h), accent), (0, 0), glow.filter(ImageFilter.GaussianBlur(s * 0.16)))
    d = ImageDraw.Draw(img, "RGBA")
    dark = mix(ground, (0, 0, 0), 0.45)
    horizon = h * 0.66

    def hills(base, amp, colour):
        pts = [(0, h)]
        for i in range(13):
            pts.append((w * i / 12, base - rnd.uniform(0, amp)))
        pts.append((w, h))
        d.polygon(pts, fill=colour)

    def person(x, y, size):
        d.ellipse([x - size * 0.13, y - size, x + size * 0.13, y - size * 0.74], fill=dark)
        d.polygon([(x - size * 0.22, y), (x - size * 0.14, y - size * 0.7), (x + size * 0.14, y - size * 0.7),
                   (x + size * 0.22, y)], fill=dark)

    if w > h and art not in ("moon", "sea", "planet", "window"):
        # Backdrops are centre-cropped tall by the app; keep a subject in the visible upper half.
        r = s * 0.2
        d.ellipse([w / 2 - r, h * 0.34 - r, w / 2 + r, h * 0.34 + r], fill=accent)

    if art == "road":
        hills(horizon, h * 0.08, mix(sky, ground, 0.72))
        d.polygon([(w * 0.47, horizon), (w * 0.53, horizon), (w * 0.95, h), (w * 0.05, h)], fill=dark)
        for i in range(5):
            y = horizon + (h - horizon) * (i / 5) ** 1.4
            d.rectangle([w / 2 - 2 - i, y, w / 2 + 2 + i, y + 8 + i * 6], fill=accent + (210,))
        person(w * 0.5, h * 0.80, s * 0.24)
    elif art == "moon":
        r = s * 0.23
        d.ellipse([gx - r, gy - r, gx + r, gy + r], fill=accent)
        hills(horizon, h * 0.12, mix(ground, sky, 0.18))
        hills(h * 0.76, h * 0.07, dark)
        person(w * 0.36, h * 0.74, s * 0.19)
    elif art == "rain":
        hills(horizon + h * 0.05, h * 0.09, dark)
        person(w * 0.52, h * 0.76, s * 0.34)
        cx, cy, r = w * 0.52, h * 0.76 - s * 0.37, s * 0.21
        d.pieslice([cx - r, cy - r, cx + r, cy + r], 180, 360, fill=accent)
        for _ in range(150):
            x, y = rnd.uniform(0, w), rnd.uniform(0, h)
            d.line([(x, y), (x - 6, y + 24)], fill=(255, 255, 255, 60), width=2)
    elif art == "window":
        d.rectangle([0, 0, w, h], fill=dark + (170,))
        x0, y0, x1, y1 = w * 0.27, h * 0.14, w * 0.73, h * 0.66
        d.rounded_rectangle([x0, y0, x1, y1], radius=(x1 - x0) / 2, fill=accent)
        d.line([((x0 + x1) / 2, y0), ((x0 + x1) / 2, y1)], fill=dark, width=max(4, w // 70))
        d.line([(x0, (y0 + y1) / 2), (x1, (y0 + y1) / 2)], fill=dark, width=max(4, w // 70))
        person(w * 0.58, y1, s * 0.34)
    elif art == "bus":
        hills(horizon, h * 0.05, dark)
        x0, y0, x1, y1 = w * 0.14, h * 0.45, w * 0.86, h * 0.68
        d.rounded_rectangle([x0, y0, x1, y1], radius=s * 0.06, fill=accent)
        for i in range(5):
            wx = x0 + (x1 - x0) * (0.05 + i * 0.19)
            d.rounded_rectangle([wx, y0 + h * 0.025, wx + (x1 - x0) * 0.14, y0 + h * 0.10], radius=8, fill=dark)
        for wx in (x0 + (x1 - x0) * 0.2, x0 + (x1 - x0) * 0.8):
            d.ellipse([wx - s * 0.06, y1 - s * 0.06, wx + s * 0.06, y1 + s * 0.06], fill=(10, 10, 14), outline=accent, width=4)
    elif art == "sea":
        r = s * 0.19
        d.ellipse([gx - r, horizon - r, gx + r, horizon + r], fill=accent)
        d.rectangle([0, horizon, w, h], fill=mix(ground, sky, 0.12))
        for i in range(28):
            y = horizon + 8 + (h - horizon) * (i / 28) ** 1.2
            x = gx + rnd.uniform(-r, r)
            half = rnd.uniform(10, r * 0.9)
            d.line([(x - half, y), (x + half, y)], fill=accent + (110,), width=3)
        d.polygon([(w * 0.22, h * 0.76), (w * 0.52, h * 0.76), (w * 0.46, h * 0.80), (w * 0.27, h * 0.80)], fill=dark)
        person(w * 0.37, h * 0.76, s * 0.14)
    elif art == "planet":
        r = s * 0.29
        d.ellipse([gx - r, gy - r, gx + r, gy + r], fill=mix(accent, ground, 0.25))
        d.ellipse([gx - r * 0.8, gy - r, gx + r * 1.2, gy + r * 0.8], fill=accent + (90,))
        d.arc([gx - r * 1.7, gy - r * 0.45, gx + r * 1.7, gy + r * 0.45], -15, 195, fill=(255, 240, 214), width=max(3, w // 90))
        hills(h * 0.74, h * 0.06, dark)
        person(w * 0.5, h * 0.72, s * 0.17)
    elif art == "trees":
        hills(horizon, h * 0.14, mix(ground, sky, 0.3))
        for i in range(11):
            x = w * (i / 10) + rnd.uniform(-20, 20)
            th = s * rnd.uniform(0.18, 0.42)
            base = h * 0.78
            d.polygon([(x - th * 0.22, base), (x, base - th), (x + th * 0.22, base)], fill=dark)
        d.rectangle([0, h * 0.77, w, h], fill=dark)
        d.rectangle([w * 0.60, h * 0.71, w * 0.66, h * 0.76], fill=accent)
    elif art == "city":
        x = 0.0
        while x < w:
            bw = rnd.uniform(w * 0.08, w * 0.17)
            top = h * rnd.uniform(0.34, 0.62)
            d.rectangle([x, top, x + bw, h], fill=dark)
            for wy in range(int(top) + 14, int(h * 0.74), 24):
                for wx in range(int(x) + 8, int(x + bw) - 8, 18):
                    if rnd.random() < 0.3:
                        d.rectangle([wx, wy, wx + 6, wy + 10], fill=accent + (220,))
            x += bw + 3
        person(w * 0.5, h * 0.80, s * 0.22)
    elif art == "peaks":
        for base, lift, tint in ((h * 0.64, h * 0.30, 0.42), (h * 0.74, h * 0.22, 0.75)):
            for i in range(3):
                cx = w * (0.12 + i * 0.38 + rnd.uniform(-0.06, 0.06))
                top = base - lift * rnd.uniform(0.6, 1.0)
                d.polygon([(cx - w * 0.34, base), (cx, top), (cx + w * 0.34, base)], fill=mix(sky, ground, tint))
                d.polygon([(cx - w * 0.06, top + h * 0.045), (cx, top), (cx + w * 0.06, top + h * 0.045)], fill=accent)
            d.rectangle([0, base, w, h], fill=mix(sky, ground, tint))
        d.rectangle([0, h * 0.74, w, h], fill=dark)
        person(w * 0.46, h * 0.74, s * 0.15)
    else:  # lanterns
        hills(horizon + h * 0.06, h * 0.08, dark)
        for _ in range(22):
            x, y = rnd.uniform(0.05, 0.95) * w, rnd.uniform(0.06, 0.60) * h
            size = rnd.uniform(0.018, 0.05) * s
            d.ellipse([x - size * 2.2, y - size * 2.2, x + size * 2.2, y + size * 2.2], fill=accent + (30,))
            d.rounded_rectangle([x - size, y - size * 1.3, x + size, y + size * 1.3], radius=size * 0.6, fill=accent)
        person(w * 0.44, h * 0.78, s * 0.2)
        person(w * 0.57, h * 0.78, s * 0.14)

    noise = Image.effect_noise((w, h), 14).convert("RGB")
    return Image.blend(img, noise, 0.06)


def lettering(img: Image.Image, title: str) -> None:
    w, h = img.size
    d = ImageDraw.Draw(img, "RGBA")
    for y in range(int(h * 0.56), h):
        d.line([(0, y), (w, y)], fill=(6, 5, 8, int(190 * (y - h * 0.56) / (h * 0.44))))
    words = title.upper().split()
    lines = [" ".join(words)]
    if len(title) > 11 and len(words) > 1:
        cut = (len(words) + 1) // 2
        lines = [" ".join(words[:cut]), " ".join(words[cut:])]
    size = int(w * 0.17)
    while size > 10 and max(ImageFont.truetype(str(SERIF), size).getlength(line) for line in lines) > w * 0.86:
        size -= 2
    font = ImageFont.truetype(str(SERIF), size)
    y = h * 0.83 - len(lines) * size * 0.98
    for line in lines:
        d.text((w / 2, y), line, font=font, fill=(252, 246, 236), anchor="ma")
        y += size * 0.98


ARTWORK: dict[tuple[str, int], bytes] = {}


def draw(key: tuple[str, int]) -> tuple[tuple[str, int], bytes]:
    return key, artwork(*key)


def artwork(kind: str, movie_id: int) -> bytes:
    title, _k, _o, _s, _g, art, sky, ground, accent = RAW[movie_id - 9000]
    if kind == "p":
        img = scene(1000, 1500, art, sky, ground, accent, movie_id)
        lettering(img, title)
        img = img.resize((667, 1000), Image.Resampling.LANCZOS)
    else:
        img = scene(3840, 2160, art, sky, ground, accent, movie_id + 1).resize((1920, 1080), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    img.save(out, "JPEG", quality=90)
    return out.getvalue()


# ---------------------------------------------------------------------------
# Demo account
# ---------------------------------------------------------------------------

USER = {"id": "00000000-0000-4000-8000-000000000001", "name": "Aarav", "email": "aarav@example.test",
        "emailVerified": True, "image": None, "createdAt": stamp(24 * 400), "updatedAt": stamp(24)}


def author(n: int, username: str, name: str) -> dict:
    return {"id": f"00000000-0000-4000-8000-00000000000{n}", "username": username, "displayName": name, "avatarUrl": None}


ME = author(1, "aarav", "Aarav")
TASTE = {"country": "IN", "industries": [], "languages": ["hi", "en"],
         "genres": [{"id": 18, "name": "Drama"}, {"id": 53, "name": "Thriller"}, {"id": 878, "name": "Sci-Fi"}],
         "directors": [], "moods": ["Tense", "Heartfelt"], "discoveryLevel": 25, "onboardingCompleted": True}

entries = []


def add_entry(title: str, status: str, rating=None, favorite=False, days_ago=1):
    movie = BY_TITLE[title]
    entries.append({
        "id": len(entries) + 1, "movieId": movie["id"], "mediaType": movie["mediaType"], "title": title,
        "posterPath": movie["posterPath"], "releaseDate": movie["releaseDate"], "status": status,
        "rating": rating, "favorite": favorite, "watchedAt": stamp(24 * days_ago) if status == "watched" else None,
        "runtime": 128, "updatedAt": stamp(24 * days_ago),
    })


for n, (t, r, f) in enumerate([
    ("The Long Take", 10, True), ("Monsoon Letters", 9, True), ("Lantern Road", 9, False), ("Saltwater", 8, False),
    ("Neon Bazaar", 8, False), ("Paper Moon Hotel", 7, False), ("The Glass Orchard", 8, True),
    ("Winter Atlas", 7, False), ("Copper Sky", 6, False), ("Kite Season", 9, False), ("Blue Hour Diner", 8, False),
    ("Rooftop Cinema", 10, True), ("Marigold Lane", 8, False), ("Far Signal", 7, False), ("Two Umbrellas", 9, True),
    ("North Of Monday", 8, False), ("Tide Table", 7, False), ("Ghat Road", 8, False),
]):
    add_entry(t, "watched", r, f, n + 1)
add_entry("Small Hours", "watched", 9, False, 3)
for n, t in enumerate(["Night Bus", "The Quiet Hour", "Hill Town", "Amber Station"]):
    add_entry(t, "watchlist", days_ago=n + 1)


def review(n: int, title: str, who: dict, rating: int, verdict: str, vibes: list[str], body: str, likes: int,
           hours: int) -> dict:
    movie = BY_TITLE[title]
    return {"id": n, "movieId": movie["id"], "mediaType": movie["mediaType"], "title": title,
            "posterPath": movie["posterPath"], "releaseDate": movie["releaseDate"], "rating": rating, "body": body,
            "genreRatings": {}, "vibes": vibes, "verdict": verdict, "tagged": [], "createdAt": stamp(hours),
            "updatedAt": stamp(hours), "author": who, "likeCount": likes, "likedByMe": n == 1,
            "isMine": who["id"] == USER["id"]}


REVIEWS = [
    review(1, "The Long Take", author(2, "meera", "Meera"), 10, "perfection", ["Tense", "Slow-burn"],
           "Slow-burn that earns its ending. I did not move for the last twenty minutes.", 48, 2),
    review(2, "Night Bus", author(3, "kabir", "Kabir"), 5, "time_pass", ["Funny"],
           "Fun for one ride. The second half takes a long detour.", 17, 5),
    review(3, "Lantern Road", author(4, "zoya", "Zoya"), 9, "go_for_it", ["Heartfelt", "Dreamlike"],
           "Take your family. Take tissues. Worth every rupee of the ticket.", 31, 9),
    review(4, "Copper Sky", author(5, "rohan", "Rohan"), 3, "bakwaas", ["Slow-burn"],
           "Pretty dust, no story. Skip it.", 9, 20),
    review(5, "Monsoon Letters", ME, 9, "go_for_it", ["Heartfelt", "Nostalgic"],
           "Rewatched it during the rain. Still perfect.", 12, 30),
]

WATCHED = [e for e in entries if e["status"] == "watched"]
PROFILE = {
    **ME, "bio": "Stays for the credits.", "createdAt": stamp(24 * 400),
    "stats": {"watched": 128, "watchlist": 34, "reviews": 21, "favorites": 9, "watchMinutes": 15420},
    "reviews": [REVIEWS[4]], "favorites": [e for e in entries if e["favorite"]], "taste": TASTE,
    "showWatchTime": True,
}


def bar(label: str, affinity: float, count: int) -> dict:
    return {"key": label.lower(), "label": label, "affinity": affinity, "confidence": 0.8, "count": count}


DNA = {
    "genres": [bar("Drama", 0.92, 41), bar("Thriller", 0.81, 27), bar("Sci-Fi", 0.70, 18), bar("Romance", 0.58, 12)],
    "emotions": [bar("Tense", 0.88, 30), bar("Heartfelt", 0.79, 24), bar("Slow-burn", 0.66, 17), bar("Dreamlike", 0.52, 9)],
    "industries": [bar("Bollywood", 0.8, 30), bar("Hollywood", 0.7, 25)], "languages": [], "negativeGenres": [],
    "sampleSize": 128, "confidence": 0.82, "updatedAt": stamp(3),
}


def reasoned(movie: dict, reason: str) -> dict:
    return {**movie, "reason": reason}


FOR_YOU = [
    reasoned(BY_TITLE["Harvest Moon"], "Because you loved The Long Take"),
    reasoned(BY_TITLE["Night Bus"], "Because you loved Rooftop Cinema"),
    reasoned(BY_TITLE["Paper Moon Hotel"], "Matches your Drama taste"),
    reasoned(BY_TITLE["Saltwater"], "A heartfelt pick"),
    reasoned(BY_TITLE["Neon Bazaar"], "Because you like Thriller"),
    reasoned(BY_TITLE["Lantern Road"], "Loved by viewers like you"),
    reasoned(BY_TITLE["Winter Atlas"], "Something new for you"),
    reasoned(BY_TITLE["The Glass Orchard"], "A dreamlike pick"),
    reasoned(BY_TITLE["Monsoon Letters"], "Because you loved Lantern Road"),
    reasoned(BY_TITLE["Copper Sky"], "A slow-burn pick"),
]

RECOMMENDATIONS = {
    "requestId": "demo", "modelVersion": "demo", "personalized": True,
    "hero": reasoned(BY_TITLE["Harvest Moon"], "Because you loved The Long Take"),
    "heroReason": "Because you loved The Long Take",
    "rails": [{"key": "for-you", "title": "For you", "movies": FOR_YOU}], "reserve": [],
    "taste": TASTE, "tasteDna": DNA,
}

SECTIONS = {k: {"status": "live"} for k in ["trending", "popular", "topRated", "upcoming", "nowPlaying", "regional", "genres"]}
HOME = {
    "trending": RELEASED, "popular": RELEASED[::-1], "topRated": sorted(RELEASED, key=lambda m: -m["voteAverage"]),
    "upcoming": UPCOMING, "nowPlaying": RELEASED[:8], "regional": RELEASED[2:], "country": "IN",
    "genres": [{"id": i, "name": n} for i, n in GENRES], "source": "tmdb", "sections": SECTIONS,
}


def page(results: list[dict]) -> dict:
    return {"page": 1, "totalPages": 1, "totalResults": len(results), "results": results, "source": "tmdb"}


def calendar(query: dict) -> dict:
    lo, hi = query.get("from", [day(-30)])[0], query.get("to", [day(30)])[0]
    items = [m for m in FILMS if lo <= m["releaseDate"] <= hi]
    seasons = [{"id": m["id"], "title": m["title"], "posterPath": m["posterPath"], "releaseDate": m["releaseDate"],
                "season": 2, "voteAverage": m["voteAverage"], "popularity": m["popularity"] + 900}
               for m in CATALOG if m["mediaType"] == "tv" and lo <= m["releaseDate"] <= hi]
    return {"items": items, "seasons": seasons}


def detail(movie: dict) -> dict:
    names = dict(GENRES)
    return {
        **movie, "runtime": 128, "tagline": "Stay for the last frame.", "status": "Released",
        "genres": [{"id": g, "name": names[g]} for g in movie["genreIds"]], "budget": 0, "revenue": 0,
        "productionCountries": [{"code": "IN", "name": "India"}], "collection": None, "cast": [], "crew": [],
        "productionCompanies": [], "similar": FILMS[1:8], "providers": [], "streamingLink": None, "trailerKey": None,
        "community": {"ratingCount": 1240, "averageRating": 8.7, "reviewCount": 212,
                      "vibes": [{"label": "Tense", "count": 140}, {"label": "Slow-burn", "count": 96}],
                      "verdicts": [{"verdict": "perfection", "count": 120}, {"verdict": "go_for_it", "count": 70},
                                   {"verdict": "time_pass", "count": 17}, {"verdict": "bakwaas", "count": 5}]},
    }


def api(method: str, path: str, query: dict):
    if path == "/api/movies/home":
        return HOME
    if path == "/api/movies/interest":
        return {"window": "week", "source": "tmdb",
                "movies": [{**m, "communityCount": 90 - i * 7} for i, m in enumerate(RELEASED[:10])]}
    if path == "/api/movies/providers":
        return {"country": "IN", "countryName": "India", "providers": []}
    if path == "/api/movies/discover":
        return page(RELEASED)
    if path == "/api/movies/calendar":
        return calendar(query)
    if path in ("/api/movies/search", "/api/search"):
        return {**page(CATALOG), "fuzzy": False}
    match = re.fullmatch(r"/api/movies/(\d+)", path)
    if match and int(match[1]) in BY_ID:
        return detail(BY_ID[int(match[1])])
    if path == "/api/tv/new-releases":
        return {"releases": [], "country": "IN", "source": "tmdb"}
    if path == "/api/tv/catalog":
        return {"shows": []}
    if path == "/api/tv/progress":
        return {"shows": [], "episodes": [], "nextOffset": None}
    if path == "/api/collections":
        return {"collections": []}
    if path == "/api/recommendations":
        return RECOMMENDATIONS
    if path == "/api/recommendations/contextual":
        return {"requestId": "mood", "modelVersion": "demo", "tasteDna": DNA, "items": FOR_YOU,
                "context": {"moods": [], "maxRuntime": None, "company": "solo", "exploration": 25}}
    if path == "/api/reviews":
        if query.get("author") == ["me"]:
            return {"reviews": [REVIEWS[4]]}
        if "movieId" in query:
            return {"reviews": [r for r in REVIEWS if str(r["movieId"]) == query["movieId"][0]]}
        return {"reviews": REVIEWS}
    if path == "/api/library":
        return {"entries": entries, "nextCursor": None, "revision": "demo-1"} if method == "GET" else {"entry": entries[0]}
    if path == "/api/profile":
        return {"profile": PROFILE}
    if path == "/api/preferences":
        return {"preferences": TASTE}
    if path == "/api/settings":
        return {"settings": {"profileVisibility": "public", "allowTagging": True, "showWatchTime": True,
                             "emailNotifications": False, "taggingNotifications": True, "releaseReminders": True}}
    if path == "/api/notifications":
        return {"notifications": [], "count": 0}
    if path == "/api/reminders":
        return {"reminders": [], "reminder": None}
    if path == "/api/blocks":
        return {"users": []}
    if path == "/api/account/backfill":
        return {"filled": 0}
    return {"ok": True}


class Handler(BaseHTTPRequestHandler):
    def send(self, body: bytes, kind: str, headers: dict | None = None):
        self.send_response(200)
        self.send_header("content-type", kind)
        self.send_header("content-length", str(len(body)))
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def handle_any(self):
        length = int(self.headers.get("content-length") or 0)
        if length:
            self.rfile.read(length)
        url = urlparse(self.path)
        image = re.search(r"/([pb])(\d+)\.jpg$", url.path)
        if image and int(image[2]) in BY_ID:
            return self.send(ARTWORK[image[1], int(image[2])], "image/jpeg")
        headers = {}
        # The app's two origins were rewritten to these prefixes by patch_apk.py.
        if url.path.startswith("/auth/"):
            signing_in = url.path.endswith("/sign-in/email")
            signed_in = signing_in or "session_token=" in (self.headers.get("cookie") or "")
            session = {"id": "demo", "token": "demo.demo.demo", "userId": USER["id"],
                       "expiresAt": stamp(-24 * 30), "createdAt": stamp(1), "updatedAt": stamp(1)}
            if signing_in:
                payload = {"token": "demo-session", "user": USER, "redirect": False}
                headers["set-cookie"] = "__Secure-neon-auth.session_token=demo-session; Path=/"
            else:
                payload = {"session": session, "user": USER} if signed_in else None
        else:
            path = re.sub(r"^/demo(api)?", "", url.path)
            payload = api(self.command, path, parse_qs(url.query))
        self.send(json.dumps(payload).encode(), "application/json", headers)

    do_GET = do_POST = do_PATCH = do_DELETE = handle_any


if __name__ == "__main__":
    # Draw every poster up front so no capture catches a half-loaded grid.
    with ProcessPoolExecutor() as pool:
        ARTWORK.update(pool.map(draw, [(kind, m["id"]) for m in CATALOG for kind in "pb"]))
    print("demo backend on http://127.0.0.1:8787")
    ThreadingHTTPServer(("127.0.0.1", 8787), Handler).serve_forever()
