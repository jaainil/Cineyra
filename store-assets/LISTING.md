# Cineyra — store listing & SEO pack

Everything needed to fill the Google Play Console, App Store Connect, and
F-Droid listings. Exact, paste-ready copy lives in one canonical file per
store — edit those files, not this summary:

| Store | Canonical copy | Machine-readable / metadata file |
| --- | --- | --- |
| Google Play | [`google-play.md`](./google-play.md) | — |
| Apple App Store | [`app-store.md`](./app-store.md) | [`store.config.json`](./store.config.json) (Expo Metadata push) |
| F-Droid | [`fdroid/com.juhenza.cineyra.yml`](./fdroid/com.juhenza.cineyra.yml) | same YAML (submit as-is) |

Asset files live under `store-assets/` (see inventory at the bottom).
Apple metadata is pushed with Expo Metadata after the first binary is
uploaded (see [`../RELEASE.md`](../RELEASE.md)).

## SEO / ASO strategy

One shared description (2,362 chars, under every store's 4,000 limit) is
reused verbatim on all three stores; only the title/short fields differ,
because each store indexes fields differently.

**Indexed-term placement (no wasted repetition):**

| Field | Terms it targets |
| --- | --- |
| Play title (30) / Apple title (30) | `Cineyra: Movie Diary & Reviews` — brand + *movie diary* + *reviews* |
| Play short description (71/80) | *movie diary · watchlist · track films & TV · what to watch tonight* |
| Apple subtitle (26/30) | *track TV · log · rate films* — deliberately zero overlap with the title |
| Apple keywords (98/100) | *watchlist · what to watch · recommendations · ratings · discover · reminders · calendar · community · shows · cinema* — zero overlap with title/subtitle (Apple ignores repeated words) |
| F-Droid name + summary (89/120) | *Cineyra* + *movie diary & TV tracker* |
| All descriptions | Long-tail intent phrases in natural copy: *what to watch tonight*, *track TV episodes*, *where to stream*, *upcoming movies*, *new seasons*, *regional release calendar* |

Rules followed:

- **No keyword stuffing.** Every term appears in a sentence a human would
  write; stores demote listings whose copy reads like a keyword list.
- **No competitor trademarks.** We do not name other apps (e.g. Letterboxd)
  in listing copy — comparative/trademark use in metadata risks a Play
  rejection under the misleading-claims/metadata policy. Users searching
  those terms still find Cineyra via *movie diary / watchlist / reviews*.
- **Brand first, category second.** `Cineyra:` keeps the brand searchable
  while the category terms do the discovery work in the remaining 22 chars.
- **Localisation next step:** after en-US ranks, add en-IN (same copy) and
  consider hi-IN in Play Console custom listings — the catalogue already
  defaults to India and leans into Indian cinema.

## Google Play listing (en-US)

Full paste-ready copy: [`google-play.md`](./google-play.md).

| Field | Value |
| --- | --- |
| Title (30/30) | Cineyra: Movie Diary & Reviews |
| Short description (71/80) | Movie diary & watchlist — track films & TV. Find what to watch tonight. |
| Category | Entertainment |
| Tags (pick up to 5 in Console) | Movies & TV themes: movies, TV shows, reviews & ratings, watchlist & tracking, recommendations |
| Contact email | support@altctrlai.com |
| Website | https://cineyar.altctrlai.com |
| Phone | TODO: add a monitored support number in Play Console store settings |

## Apple App Store listing (en-US)

Full paste-ready copy: [`app-store.md`](./app-store.md), machine-readable in
[`store.config.json`](./store.config.json). Key fields:

- Title (30/30): **Cineyra: Movie Diary & Reviews**
- Subtitle (26/30): **Track TV, log & rate films**
- Keywords (98/100): `watchlist,what to watch,recommendations,ratings,discover,reminders,calendar,community,shows,cinema`
- Promotional text (98/170): "Your movie diary & TV tracker. Log, rate and review films — and always know what to watch tonight."
- Category: Entertainment · Copyright: 2026 JUHENZA PRIVATE LIMITED
- Marketing URL: https://cineyar.altctrlai.com
- Support URL: https://cineyar.altctrlai.com/legal/about
- Privacy Policy URL: https://cineyar.altctrlai.com/legal/privacy
  (**must be live before submission** — see the backend blocker in
  RELEASE.md)
- Account deletion URL: https://cineyar.altctrlai.com/legal/delete-account
  (in-app deletion in Settings satisfies Apple's guideline; keep the web
  page live for Play and for users who cannot sign in)
- Age rating advisory: see `apple.advisory` in store.config.json
  (mild violence/horror/profanity/alcohol references from film catalogue
  and user reviews; no gambling, no sexual content, no unrestricted web
  access). Confirm the generated rating in App Store Connect.
- App Privacy ("nutrition labels") draft: mirror the Data safety table
  below — Contact Info (email, name, user ID) linked to identity for
  account; User Content (photos, reviews) linked to identity; Location
  (coarse) not linked; Diagnostics (crash data) not linked; no tracking
  (no ATT prompt needed — no third-party ad tracking).

## F-Droid listing

Metadata file: [`fdroid/com.juhenza.cineyra.yml`](./fdroid/com.juhenza.cineyra.yml)
(submit via fdroiddata). Summary: "Movie diary & TV tracker — log, rate and
review films and shows, with personalised picks." (89/120). Category:
Entertainment. Anti-features declared: `NonFreeNet` (own servers + TMDB +
optional server-side AI) and `Tracking` (self-hosted Bugsink crash reports,
no ad tracking). Submission blockers and rationale:
[`fdroid/README.md`](./fdroid/README.md) — notably, replace the stock Expo
template `LICENSE` and provide a reproducible local (Gradle) build path
before submitting; EAS cloud builds are not reproducible on F-Droid's
build servers.

## Screenshot order & captions

Upload in this order on both stores (Play: mockups or exact-UI screenshots;
Apple: mockups recommended). Captions match the headlines baked into the
mockup set (`mockup-template/index.html`):

| # | File | Caption |
| --- | --- | --- |
| 1 | `01-home` | Cinema that understands you — trending, upcoming & top-rated for your country |
| 2 | `02-movie` | Every film, beautifully told — cast, streaming, box office & community verdicts |
| 3 | `03-discover` | Find your next obsession — search, shuffle & browse films and series |
| 4 | `04-mood-match` | Not sure what to watch? Pick a feeling — get tonight's lineup |
| 5 | `05-library` | Your life, in frames — watchlist, watched, favourites & ratings |
| 6 | `06-feed` | Honest takes, real members — community reviews & verdicts, from Bakwaas to Perfection |
| 7 | `07-profile` | Taste DNA — the shape of your film brain |
| 8 | `08-sign-in` | Stay for the credits — your free film diary in seconds |

## Google Play declarations (draft answers — confirm before submitting)

**App access:** No login required to browse. Reviewers can use Home,
Discover, film/series pages and search signed out. Sign-up is optional and
available in-app. For the Play Console declaration, a dedicated
email-verified demo account (`play-review@altctrlai.com`, name "Play
Reviewer") has been created on the production Neon Auth branch and its
sign-in tested against both Neon Auth and the deployed API. Paste its
credentials from the gitignored local file
`store-assets/play-review-account.local.txt` (never commit that file);
the "any other information" field there covers skipping onboarding and
the absence of 2-step verification or paid gates.

**Ads:** No ads. **In-app purchases / subscriptions:** None.

**Content rating (IARC):** Category = **All Other App Types** (Cineyra is an
entertainment/movie-diary app — not a game, and not primarily social or
communication despite secondary community reviews); rating contact email
`support@altctrlai.com`. Draft answers: Violence — mild (film posters/backdrops
may depict violence); Horror themes — mild/infrequent; Sexual content —
none beyond mild poster imagery; Strong language — possible in
user-generated reviews (unfiltered user content, moderate swearing may
appear); Controlled substances — references in film metadata only;
Gambling — none; User interaction — users can share/publish reviews and
message-free social features (no direct messaging); Digital purchases —
none. Target age: **13+** (matches the in-app minimum age in
`src/constants/legal.ts`).

**Target audience:** 13 and over. Not directed at children.

**Photo/video permissions declaration:** Photos/camera are core
functionality — users photograph tickets and pick screenshots to log
screenings and import film lists. No background photo access.

**Data safety draft:**

| Data type | Collected | Shared | Purpose | Notes |
| --- | --- | --- | --- | --- |
| Name, email address, username | Yes (account) | No | Account management, authentication | Email verification enforced server-side |
| User IDs | Yes | No | Account, reviews, library sync | |
| Photos (user-selected) | Yes | Server processors* | Ticket scanning, import from screenshots | *Sent to backend; AI OCR only when the user uses scan/import |
| App activity (watchlist, ratings, reviews, favourites, follows) | Yes (optional account) | Public reviews only, per privacy settings | Core functionality | Private library items are not public |
| Approximate location (country) | Yes, only when user taps "use my location" | No | Streaming availability & release dates for the user's country | Coarse country only is stored |
| Precise location | No — `ACCESS_FINE_LOCATION` is blocked in `app.json`; only coarse/low-accuracy country detection is requested | — | — | Declare approximate location only in Console |
| App info & performance (crash reports) | Yes | Bugsink (error tracking) | Diagnostics, crash fixing | Only error tracking; no tracing/replay |
| Device/other IDs | Advertising ID: **No** | — | — | No ad SDKs |

- Data is encrypted in transit (HTTPS).
- Users can request deletion in-app (Profile → Settings → Delete account)
  and export their data (Download my data). Deletion deletes account and
  app data.
- **Account deletion URL (Play Console field):**
  https://cineyar.altctrlai.com/legal/delete-account — public page with
  in-app and email deletion routes; must be live before submission.
- Server processors: Neon (database/auth hosting), hosting provider for
  the web/API origin, TMDB (catalogue data via server API routes),
  OpenRouter (only when the user explicitly uses AI features such as
  ticket scanning or review help). Bugsink receives crash diagnostics.

**News / government / financial features declarations:** None apply
(not a news, government-affiliated, financial, health, or kids app).

## Asset inventory

Regenerate everything with:

```bash
npm run store:capture   # node scripts/capture-store-screenshots.mjs
npm run store:assets    # python3 scripts/generate-store-assets.py
npm run store:mockups   # node scripts/render-device-mockups.mjs (mobile-app skill device frame)
npm run store:icons     # python3 scripts/generate-brand-icons.py
```

| Asset | Path | Size | Used for |
| --- | --- | --- | --- |
| Raw phone captures | `raw-captures/phone/*.png` | 1080×1920 | Source for all posters |
| Raw tablet captures | `raw-captures/tablet/*.png` | 2048×2732 | iPad raw screenshots |
| Play icon | `play/icon-512.png` | 512×512 | Play Console store listing icon |
| Feature graphic | `play/feature-graphic-1024x500.png` | 1024×500 | Play Console feature graphic (required) |
| Play mockups (device) | `play/mockups/*.png` | 1080×1920 | **Recommended Play screenshots** (iPhone-frame posters via the `mobile-app` skill template) |
| Play mockups (flat) | `play/mockups-flat/*.png` | 1080×1920 | Alternative flat-frame posters |
| Play raw screenshots | `play/screenshots/*.png` | 1080×1920 | Exact app captures (safest for strict review) |
| Apple iPhone mockups | `apple/iphone/mockups/*.png` | 1320×2868 | **Recommended App Store 6.9" screenshots** |
| Apple iPhone raw | `apple/iphone/screenshots/*.png` | 1320×2868 | Exact captures padded to 6.9" |
| Apple iPad mockups | `apple/ipad/mockups/*.png` | 2048×2732 | App Store iPad 13" screenshots (required: `supportsTablet: true`) |
| Apple iPad raw | `apple/ipad/screenshots/*.png` | 2048×2732 | Exact iPad captures |
| F-Droid metadata | `fdroid/com.juhenza.cineyra.yml` | — | F-Droid submission (see `fdroid/README.md`) |

Apple requires at least 2 screenshots per size; Play requires at least 2
phone screenshots (exact app screenshots recommended by Google — the device
mockups contain unmodified app screens inside the frame, the raw set is the
no-frame fallback).

Captures are generated from a local web export with fixture API data
built from the real bundled TMDB catalog (`src/data/catalog.json`) —
see `scripts/capture-store-screenshots.mjs`. Re-run it after UI changes
that affect these screens.

Git note: `raw-captures/` and the `mockups-flat/` alternates are
gitignored intermediates (regenerate with the commands above); the
primary mockup/screenshot sets are committed.
