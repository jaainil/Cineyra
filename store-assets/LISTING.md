# Cineyra — store listing pack

Everything needed to fill the Google Play Console and App Store Connect
listings. Asset files live under `store-assets/` (see inventory at the
bottom). Apple metadata is machine-readable in
[`store.config.json`](./store.config.json) and pushed with Expo Metadata
after the first binary is uploaded (see [`../RELEASE.md`](../RELEASE.md)).

## Google Play listing (en-US)

| Field | Value |
| --- | --- |
| Title | Cineyra |
| Short description (79/80) | Your cinematic film diary — track, rate, review and discover films you'll love. |
| Category | Entertainment |
| Tags | movies, tv shows, film diary, watchlist, reviews |
| Contact email | support@altctrlai.com |
| Website | https://cineyar.altctrlai.com |
| Phone | TODO: add a monitored support number in Play Console store settings |

### Full description

Cineyra is a cinematic film diary for people who stay for the credits.

Track what you watch, rate films out of 10, keep a private watchlist and
publish reviews to a public community — all in one app.

• Cinematic home — trending, popular, top-rated and upcoming films and
  series for your country, with streaming providers where to watch.
• Personalised recommendations — a Taste DNA profile built from your
  ratings, favourites and reviews, with a grounded reason on every pick.
• Mood Match — pick a feeling, a runtime and who's watching; get a lineup
  for tonight in seconds.
• Your library — films and series together: watchlist, watched,
  favourites and your average score.
• The Reel — public reviews with verdicts (Bakwaas / Time Pass /
  Go For It / Perfection), vibe tags and likes.
• Release reminders — follow upcoming films and series and get reminded
  before premiere day.
• Ticket scanning — photograph a ticket and Cineyra logs the screening
  for you, with manual entry anytime.
• Import from screenshots — save films from a movie list post or reel.
• Works offline — a bundled catalogue keeps every screen useful without a
  connection.

Browse trending films instantly — no account needed. Create a free
account when you're ready to keep your own diary.

This product uses the TMDB API but is not endorsed or certified by TMDB.

### What's new (1.0.0, versionCode 1)

Welcome to Cineyra 1.0 — track films and series, rate out of 10, write
reviews, and get recommendations from your own Taste DNA.

### Play Console declarations (draft answers — confirm before submitting)

**App access:** No login required to browse. All-Directions: reviewers can
use Home, Discover, film/series pages and search signed out. Sign-up is
optional and available in-app.

**Ads:** No ads. **In-app purchases / subscriptions:** None.

**Content rating (IARC) draft:** Violence — mild (film posters/backdrops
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

## Apple App Store listing (en-US)

Sourced from `store.config.json` (Expo Metadata). Key fields:

- Title: **Cineyra** · Subtitle: **Movie diary & reviews**
- Category: Entertainment · Copyright: 2026 JUHENZA PRIVATE LIMITED
- Promo text: "Cinema that understands you. Track, rate and review — and
  find your next obsession."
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
  above — Contact Info (email, name, user ID) linked to identity for
  account; User Content (photos, reviews) linked to identity; Location
  (coarse) not linked; Diagnostics (crash data) not linked; no tracking
  (no ATT prompt needed — no third-party ad tracking).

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

Screenshot order (both stores): 01 home → 02 movie → 03 discover →
04 mood match → 05 library → 06 feed → 07 profile → 08 sign-in.
Apple requires at least 2 per size; Play requires at least 2 phone
(exact app screenshots recommended by Google — the device mockups
contain unmodified app screens inside the frame, the raw set is the
no-frame fallback).

Captures are generated from a local web export with fixture API data
built from the real bundled TMDB catalog (`src/data/catalog.json`) —
see `scripts/capture-store-screenshots.mjs`. Re-run it after UI changes
that affect these screens.

Git note: `raw-captures/` and the `mockups-flat/` alternates are
gitignored intermediates (regenerate with the commands above); the
primary mockup/screenshot sets are committed.
