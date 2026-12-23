# Cineyra store assets

| Store | Listing text | Images and videos |
| --- | --- | --- |
| App Store | [`app-store/listing.md`](./app-store/listing.md) | [`app-store/README.md`](./app-store/README.md) |
| Google Play | [`play-store/listing.md`](./play-store/listing.md) | [`play-store/`](./play-store/) |

`store.config.json` is what `eas metadata:push` sends to Apple. `well-known/` holds the deep-link templates from
[`RELEASE.md`](../RELEASE.md). To rebuild the images, see [`app-store/README.md`](./app-store/README.md#rebuild).

## App Store declarations

- Account deletion URL: https://cineyar.altctrlai.com/legal/delete-account
  (in-app deletion in Settings satisfies Apple's guideline; keep the web
  page live for Play and for users who cannot sign in)
- Age rating advisory: see `apple.advisory` in store.config.json
  (mild violence/horror/profanity/alcohol references from film catalogue
  and user reviews; no gambling, no sexual content, no unrestricted web
  access). Confirm the generated rating in App Store Connect.
- App Privacy ("nutrition labels") draft: mirror the Data safety table
  below — Contact Info (email, name, user ID) linked to identity for
  account; User Content (reviews) linked to identity; Location
  (coarse) not linked; Diagnostics (crash data) not linked; no tracking
  (no ATT prompt needed — no third-party ad tracking).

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

**Photo/video permissions declaration:** None requested — camera, photos
and video capture are not used by the app.

**Data safety draft:**

| Data type | Collected | Shared | Purpose | Notes |
| --- | --- | --- | --- | --- |
| Name, email address, username | Yes (account) | No | Account management, authentication | Email verification enforced server-side |
| User IDs | Yes | No | Account, reviews, library sync | |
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
  the API/static origin, TMDB (catalogue data via server API routes),
  OpenRouter (only when the user explicitly uses AI features such as
  taste suggestions or review help). Bugsink receives crash diagnostics.

**News / government / financial features declarations:** None apply
(not a news, government-affiliated, financial, health, or kids app).
