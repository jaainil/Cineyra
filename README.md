# Cineyra

**Cineyra: Movie Discovery** by JUHENZA PRIVATE LIMITED.

A cinematic film diary for people who stay for the credits. Track what you watch, rate films out of 10, keep a private watchlist, and publish reviews to a public community — all in one Expo app.

Built with **Expo SDK 58**, **Expo Router**, **Neon Postgres + Managed Better Auth**, and **TMDB**, with native **Liquid Glass** on iOS 26+.

## Features

- **Cinematic home** — live TMDB trending, popular, top-rated and upcoming rails, plus a regional "In theatres" strip, a local-cinema spotlight, and a "New seasons & episodes" rail (for example Panchayat season 5 when India is selected), with a full-bleed hero.
- **Search & discover** — Discover defaults to a **For you** grid built from the same Taste DNA feed, with grounded reasons and genre filtering. Search, popular/top-rated/newest browsing, the mixed film-and-series browse, genre filters, shuffle and infinite film results all remain available.
- **Film pages** — backdrop, poster, runtime, director, cast, streaming providers, similar films, plus box office (budget/revenue), origin and production countries, popularity, and the franchise collection.
- **Personal library** — films and series together, filtered by All/Films/Series and watchlist, watched or favourites, with ratings and average score.
- **Public reviews** — one review per film, verdicts (Bakwaas / Time Pass / Go For It / Perfection), vibe tags, liked-by stats and public profiles. Tagging sends an invitation; accepting adds the title to the recipient’s watchlist.
- **Release discovery** — Talk of the Town ranks movies using public reviews and TMDB; Home filters by country and labels stale or unavailable release information. The release calendar shows regional releases and dated TV season premieres. Discover includes searchable collections.
- **Release reminders** — Follow an upcoming film or series and choose 0, 1, 3, 7 or 14 days before release. The server records the schedule, the Notifications screen materializes an in-app alert when it is due, and native builds also schedule a local device alert. `scripts/send-release-reminders.mjs` can run on a schedule for users who do not open the app.
- **TV series** — the same detail page as a film (watchlist, watched, rating, favourite, cast, providers, reviews) plus seasons and episodes, first/last air dates, episode counts and length, production status, networks, and last/next episode tracking. Find shows in Discover or search; everything lives in the same Library.
- **Personal recommendations** — always on for every signed-in account (signed-out browsing falls back to trending). One shared hybrid ranker, seeded by the films you love at onboarding and refined by ratings, favourites, review likes, verdicts, feelings, genre execution and watch history, mixes taste clusters, genre, industry and language affinity, director matches, emotional compatibility, recency and a vote-count prior, then diversifies the rails. Every recommendation carries a grounded reason (“Because you loved X”, “Matches your love of tense films”, “Directed by X”) with More/Less/Already watched/Not interested controls.
- **Taste DNA** — a visible, confidence-scored profile of genre, emotional, industry and language affinity built from consolidated signals. Correlated actions (favourite + 10/10 + Perfection for one film) count once, ratings are normalised per person, and old signals decay over time.
- **Mood Match** — pick up to three feelings, a runtime, who you are watching with and a discovery level. The same ranker returns a context-aware lineup without a generative AI call.
- **AI taste profile** — describe your taste in one line and AI turns it into industries, genres and directors during onboarding. Onboarding now keeps industry, original language, genre and emotional mood as separate signals, and adds films you already love. Edit everything later or skip any step.
- **Community safety** — report reviews, block people, hide removed content, and accept or decline being tagged. Removal is reflected in the feed, film pages, profiles, notifications and search.
- **Accounts** — email/password sign-up and sign-in by email or profile username through Neon Auth, with JWT-protected APIs, privacy settings, data export and in-app account deletion.
- **Privacy and legal** — in-app privacy policy, terms, about/support and a public account-deletion page (`/legal/*`, also the store URLs), TMDB attribution, plus consent-first tagging.
- **Rate limits and AI quotas** — public TMDB routes, writes and AI features are limited per IP/user; AI routes also have a daily budget.
- **Offline-first** — a bundled 192-film TMDB catalog, weighted toward Indian cinema, keeps every screen useful without a connection.
- **Dark, editorial design** — Instrument Serif + Manrope, gold-on-ink palette, native tab bar, branded app icon and splash. On iOS 26+, the tab bar, sign-in card and review toast use native Liquid Glass (`expo-glass-effect`); older iOS and Android fall back to BlurView and tinted panels. Android’s system navigation bar is themed dark with light buttons through `expo-navigation-bar`.

## Quick start

```bash
npm install
cp .env.example .env.local   # fill in the values below
npm start                    # development build (recommended)
```

The app runs on iOS, Android and web. `npm start` targets a development build;
`npm run web` runs the full web app on the same origin as the API routes.

For Expo Go (limited preview):

```bash
npm run start:go             # Expo Go
```

Build the native app once, then use `npm start`:

```bash
npx expo run:android         # local Android development build
npx expo run:ios             # local iOS development build
```

### Environment

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon pooled Postgres connection for the runtime role (server only) |
| `DATABASE_URL_UNPOOLED` | Direct connection (server/migrations only) |
| `MIGRATION_DATABASE_URL` | Owner/admin connection used only by `npm run migrate` |
| `NEON_AUTH_BASE_URL` | Managed Better Auth base URL (server only) |
| `NEON_AUTH_JWKS_URL` | JWKS used to verify access tokens (server only) |
| `EXPO_PUBLIC_NEON_AUTH_URL` | Auth URL exposed to the app |
| `EXPO_PUBLIC_APP_ORIGIN` | Origin used for auth requests (`http://localhost:8081` in dev, `https://cineyar.altctrlai.com` in production) |
| `TMDB_API_KEY` | TMDB v3 API key (server only) |
| `TMDB_API_BASE_URL` | Optional TMDB API host; use `https://api.tmdb.org/3` on networks that block `api.themoviedb.org` (server only) |
| `OPENROUTER_API_KEY` | Server-side AI key (never exposed to the app) |
| `NEON_AI_GATEWAY_BASE_URL` | Optional fallback AI Gateway branch host (server only) |
| `NEON_AI_GATEWAY_TOKEN` | Optional fallback AI Gateway credential (server only) |
| `NEON_AI_GATEWAY_MODEL` | Optional fallback model override |
| `NEON_AI_GATEWAY_ALLOW_USER_CONTENT` | Set to `true` only after verifying the configured gateway and model meet the app’s privacy policy |
| `UPSTASH_REDIS_REST_URL` | Shared Redis REST endpoint (server only; separate database per environment) |
| `UPSTASH_REDIS_REST_TOKEN` | Shared Redis REST token (server only) |
| `RATE_LIMIT_HMAC_SECRET` | HMAC key for hashed rate-limit identifiers (falls back to the Redis token) |
| `AI_GLOBAL_DAILY_LIMIT` | Shared daily AI call budget (default `500`) |
| `AI_MODEL_DAILY_LIMIT` | Per-model daily AI call budget (default `300`) |
| `AI_MAX_CONCURRENT` | Maximum in-flight paid AI calls (default `4`) |
| `AI_CIRCUIT_FAILURE_THRESHOLD` | Upstream failures before the AI breaker opens (default `5`) |
| `AI_CIRCUIT_COOLDOWN_SECONDS` | Breaker cooldown window (default `60`) |

`neon deploy` writes the Neon values into `.env.local`. The TMDB key is only read inside API routes, so it never reaches the client bundle.

AI runs through the server; the app never selects or displays a provider or model. The app loads Profile at session startup, stages a personalized Home lineup on the device, and displays the staged lineup at the next open.

### Caching, rate limits and AI controls

- **Upstash Redis** (server-only, key prefix `cineyra:`) backs the shared TMDB cache, profile/recommendation caches, rate limits, AI budgets and circuit breaker. If the variables are unset or `NODE_ENV=test`, callers fall back to Postgres or in-memory paths; production should configure Redis. Use a separate Redis database per environment.
- **Rate limiting** hashes client/user identifiers with HMAC-SHA256 and uses Upstash sliding windows. If Redis errors or times out, limits fall back to the atomic PostgreSQL `rate_limits` ledger; login and other critical limits fail closed if both are unavailable.
- **TMDB** caches responses in Redis and process memory with stale-while-revalidate, negative caching for missing titles, a distributed fetch lock and a concurrency cap.
- **Profiles** cache only viewer-independent public data keyed by a per-user revision; watch time is only cached when the owner allows it, and owner views are never served from shared cache.
- **AI** calls reserve a global and per-model daily budget plus a concurrency slot before reaching OpenRouter or Neon AI Gateway. Repeated upstream failures open a circuit breaker. When Redis is configured but unavailable, paid calls fail closed.

### Recommendation load budget

Home should not make the database work harder each time it opens:

- **One bounded read** returns saved taste, at most 100 library rows, 60 reviews, 20 liked reviews, 200 feedback rows and 20 watchlist rows. No vector reads or writes.
- **Two bounded aggregates** cover emotional fingerprints (`reviews.vibes`) and genre execution (`reviews.genre_ratings`) for the retrieved candidates only.
- **One exclusion check** covers only the retrieved candidates, so an old watch or an explicit “not interested” can never resurface.
- **No per-user TMDB calls for candidate pools.** Trending, quality, genre, industry, language, mood, company and director pools are shared and cached for an hour; in-flight requests are de-duplicated. At most three per-user seed pools are read.
- **The saved lineup is reused for 30 minutes.** New activity clears it after a four-second debounce and the next lineup is staged in the background; direct recommendation feedback refreshes immediately. The server does not cache a user lineup in memory because API routes are separate module instances; shared candidate pools remain cached.
- **Zero generative AI calls** serve the standard feed or Mood Match. AI stays limited to explicit onboarding and review requests.
- **Discover reuses the staged lineup**, so its For you grid adds no recommendation request; only the visible subset is logged as a separate surface.
- **Impressions are logged once per shown lineup** (`recommendation_impressions`) so future experiments can separate ranker quality from popularity bias.


## Error monitoring

Crashes and unhandled errors are sent to Bugsink through the Sentry React Native SDK, configured with a Bugsink DSN. Only error tracking is enabled: tracing, replay, profiling, logs and sessions are off.

- The public DSN lives in `src/constants/monitoring.ts` and can be overridden with `EXPO_PUBLIC_SENTRY_DSN`.
- `app.json` points the Expo plugin at `https://bugsink.altctrlai.com/` with uploads disabled so builds work without a token.
- To upload JavaScript source maps, set `SENTRY_AUTH_TOKEN` (from Bugsink), confirm `SENTRY_ORG`/`SENTRY_PROJECT`, then remove `disableAutoUpload` from the plugin config. Upload before shipping: Bugsink symbolicates at ingestion time.
- Bugsink does not symbolicate native crashes as completely as Sentry; JS stack traces are the primary signal.

## Architecture

Recommendations run through the **Cineyra Taste Engine v2**: one bounded signal read, a confidence-scored Taste DNA profile, shared multi-source candidate retrieval, emotional and context-aware weighted ranking, diversified rails with grounded reasons, and an explicit feedback loop. Stage 1 is deliberately rule-based so it can ship without a training pipeline; collaborative filtering, learned rankers and social compatibility are Stage 2 work once interaction density is high enough.

```text
src/app/
  (tabs)/            home · discover · library · feed · profile
  movie/[id].tsx     film detail
  user/[username]    public profile
  for-you.tsx        Mood Match discovery
  write-review.tsx   review composer (modal)
  sign-in.tsx        sign-up / sign-in (modal)
  api/               Expo Router server routes
src/lib/             auth, API client, library state, offline catalog
src/server/          TMDB proxy, Neon queries, JWT verification
src/components/      tab bar + reusable UI
src/data/catalog.json  bundled offline TMDB snapshot
```

### API routes

| Route | Description |
| --- | --- |
| `GET /api/recommendations` | Personal lineup, Taste DNA, reasoned rails |
| `GET /api/recommendations/contextual?moods=&maxRuntime=&company=&exploration=` | Mood / runtime / company discovery |
| `POST /api/recommendations/feedback` | More like this / less like this / already watched / not interested |
| `POST /api/recommendations/impressions` | Bounded impression logging for evaluation |
| `GET /api/movies/home` | Trending / popular / top rated / upcoming / now playing / regional spotlight + genres |
| `GET /api/tv/new-releases` | New seasons, series premieres and fresh/upcoming episodes for the viewer's country |
| `GET /api/search?query=` | Films and series together, typo-tolerant with offline fallback |
| `GET /api/movies/search?query=` | Film-only search with offline fallback |
| `GET /api/movies/discover?genre=&sort=` | Filtered discovery, paginated |
| `GET /api/movies/:id` | Detail, cast, crew, providers, recommendations |
| `GET/POST /api/library` | Read and upsert films and series in watchlist / watched / rating / favourite |
| `GET/POST /api/reviews` | Public movie reviews and the community feed |
| `DELETE /api/reviews/:id` | Delete your review |
| `POST /api/reviews/like` | Set a review’s like state |
| `POST /api/auth/sign-in` | Email or username + password sign-in (username is resolved server-side) |
| `GET/PATCH /api/profile` | Your profile and settings |
| `GET /api/users/:username` | Public profile, stats, favourites, reviews |
| `GET /api/tv/catalog?query=&provider=` | Trending, popular or searched series |
| `GET /api/tv/:id?season=` | Series detail or an episode list |
| `GET/POST /api/tv/progress` | Saved series and dated episode progress |
| `POST /api/reports` | Report a review or user; admin queue with `ADMIN_USER_IDS` |
| `GET/POST /api/blocks` | List blocked people or set a block |
| `POST /api/tags` | Accept or decline a review tag |
| `GET/PATCH /api/settings` | Privacy and notification settings |
| `DELETE /api/account` | Delete the signed-in account and app data (requires `{ password }`) |
| `POST /api/account/export` | Portable JSON export of your data (requires `{ password }`) |
| `POST /api/account/backfill` | Owner-only watch-time runtime repair |
| `GET /api/health` | Readiness probe: database + required env (cached ~30s, returns 503 when unhealthy, no secrets) |
| `GET /api/health/live` | Liveness probe that never touches the database |

All write routes verify the Neon Auth JWT against the branch JWKS and resolve the user id from `sub`. Reviews, feed and stats hide `status <> 'published'`; blocked pairs disappear from feeds, profiles, search and notifications.

### Moderation

- Reports are stored in `reports`; review reports are deduplicated per reporter and capped per rolling day (tighter for accounts newer than 7 days). Auto-hide requires at least three distinct reporters and a weighted score of five (established accounts weigh 2, new accounts 1), so five new-account reports still hide a review. Actions are recorded in `review_moderation_actions`; profile reports are deduplicated per reporter.
- Set `ADMIN_USER_IDS` to a comma-separated list of user ids to read `GET /api/reports` and apply `PATCH /api/reports` (`hide`, `remove`, `dismiss`).
- Review menus expose report, block and (for your own review) delete. Hidden or removed reviews cannot be deleted by their author, so a repost cannot clear the reports.
- Tagged users receive an actionable notification; accepting adds the title to their watchlist, declining dismisses it.

### Database

The base schema lives in [`db/schema.sql`](db/schema.sql). Incremental changes live in [`db/migrations`](db/migrations) and are tracked in `schema_migrations`. Profiles are created lazily by the API on first authenticated request.

```bash
psql "$DATABASE_URL" -f db/schema.sql   # fresh install
npm run migrate                         # apply pending migrations
npm run cleanup                         # prune rate limits, old AI usage, deletion audit
```

- `0001_p0_hardening.sql` adds moderation, blocks, tag consent, settings, AI quota/rate-limit ledgers and hot-path indexes.
- `0002_p1_integrity.sql` adds `updated_at` triggers, drops the dead embedding/recommender tables and unused AI columns, and installs the retention function.
- `0004_recommendation_intelligence.sql` adds explicit moods/discovery level, recommendation feedback and impression logging. Emotional fingerprints and genre-execution scores are aggregated from existing reviews, so there is no duplicate movie-intelligence table to keep in sync.
- `0005_community_and_tv_integrity.sql` adds shared community visibility rules, moderation audit records and manual whole-show watch status. Apply it before deploying the server. Older watched shows with a rating, a review or no episodes are inferred to have been marked manually; other watched shows with episodes are treated as episode-derived.
- `0006_release_reminders.sql` adds per-title release reminder schedules and separate in-app switches for tag and release notifications. Apply it before deploying the reminder endpoints.
- `0008_pending_account_deletions.sql` keeps incomplete account identity deletions blocked and retryable after cleanup.
- `0009_deletion_retries_and_hardening.sql` records durable deletion retry metadata, deduplicates profile reports, adds partial unique reminder/report indexes and hot-path indexes, and keeps pending deletion tombstones during cleanup.
- `0010_runtime_role.sql` creates the least-privilege `cineyra_app` runtime role (DML/sequence grants, no schema ownership, no `BYPASSRLS`) and blocks writes to `schema_migrations`. Point runtime `DATABASE_URL` at a login role in `cineyra_app` and run migrations with `MIGRATION_DATABASE_URL` (or `DATABASE_URL_UNPOOLED`).
- `0011_release_reminder_notified.sql` adds notified release date/lead-time markers to reminders (so clearing notifications does not resend them and new episodes/seasons notify again) and drops the one-notification-per-title index. Apply it before deploying reminder code or running the reminder cron script.
- Review writes are a single CTE: review, tag requests, notifications and the matching library row commit together. Review ratings are the source of truth when both a rating and a review exist.
- Product ratings and likes are atomic; TV progress deletes episodes with the show and promotes a show to `watched` when episodes are marked.
- Row-level security policies live in [`db/rls.sql`](db/rls.sql) and are covered by `npm run rls:test` (PGlite cross-account tests). They are not enabled by default: the HTTP driver opens a fresh transaction per query, so enabling them requires wrapping every authenticated query in the same transaction as `select set_config('app.user_id', $userId, true)` and connecting as the non-owner `cineyra_app` role. Background jobs/admin paths need an explicit service/admin role instead of a blanket bypass.

### Data integrity

- `saveReview` uses one data-modifying CTE, so partial review/tag/notification/library states cannot commit.
- Clients send explicit like and block states so retries preserve the requested result. Public title charts and popularity signals use published reviews from public profiles; private library saves and ratings do not contribute.
- `deleteEntry` and `tv/progress` remove episode progress in the same transaction, and marking episodes promotes the show to `watched`.
- `ensureProfile` caches existence for five minutes and retries username collisions instead of returning a 500.
- `posterPath`, `releaseDate`, media type, avatar URLs and titles are validated before storage.
- The API client has a 15-second timeout, retries idempotent GETs once, and refreshes the JWT once on `401`.

## Scripts

```bash
npm start              # Expo dev server for a development build
npm run start:go       # Expo Go
npm run start:dev      # same as npm start
npm run ios            # iOS (Expo Go)
npm run android        # Android (Expo Go)
npm run web            # Web
npm run lint           # ESLint (expo lint)
npm test               # Vitest unit tests and disposable PostgreSQL integration tests
npm run test:web       # Production web export + browser smoke with local fixtures
npx tsc --noEmit       # Typecheck
npm run migrate        # Apply db/migrations using MIGRATION_DATABASE_URL / DATABASE_URL_UNPOOLED
npm run cleanup        # Retention: rate limits, AI usage, deletion audit, impressions
npm run retry:deletions # Retry pending Neon Auth identity deletions
npm run verify:release # Static guards: preview isolation, CSP, required env docs/migrations
npm run rls:test       # PGlite cross-account RLS policy tests
npm run metrics        # Recommendation exposure, feedback and north-star report
npm run test:auth      # Create a real Neon Auth user and read the session back
npm run test:p0        # Moderation, consent, settings, export, deletion E2E
npm run catalog        # Rebuild the offline TMDB catalog
npm run test:api       # End-to-end API test (needs `npx expo serve --port 8099`)
```

## Testing and CI

`.github/workflows/ci.yml` verifies pushes to `master` and pull requests: typecheck, lint, release-config checks, production dependency audit (`--audit-level=high`), Vitest (including RLS integration tests), Expo Doctor, a CycloneDX SBOM artifact, the production web smoke, and iOS/Android bundle exports. Actions are pinned to commit SHAs. `codeql.yml` runs static analysis, `gitleaks.yml` scans for committed secrets, `dependabot.yml` opens grouped weekly updates, and `maintenance.yml` runs cleanup, reminder materialization, deletion retries and recommendation metrics on a schedule (with `workflow_dispatch`). Enable branch protection on `master` requiring these checks and a review before merge.

Vitest creates a disposable in-memory PostgreSQL database, applies the schema and migrations, and checks community writes, settings, TV progress, and account export. The browser smoke uses local auth and API fixtures. To run it locally, install Chromium with `npx playwright install chromium` or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to an installed Chromium executable.

The live API scripts create test users and are opt-in. Put the disposable Neon branch credentials in `.env.test.local`, set `TEST_NEON_AUTH_URL` to that branch’s exact Auth URL, and set `TEST_NEON_DATABASE_HOST` to the database URL’s hostname. Start the local API with those same credentials; the scripts reject a remote API origin. `test:p0` marks its throwaway users verified directly.

```bash
EXPO_NO_DOTENV=1 node --env-file=.env.test.local node_modules/expo/bin/cli export --platform web
EXPO_NO_DOTENV=1 node --env-file=.env.test.local node_modules/expo/bin/cli serve --port 8099
npm run test:p0
```

Run the [native Maestro smoke](.maestro/p1-native.yaml) against a build pointed at a disposable environment. Start signed out and use a verified fixture account with one pending review tag. Supply `SMOKE_EMAIL`, `SMOKE_PASSWORD`, and `SMOKE_TAGGED_TITLE`, then run `maestro test .maestro/p1-native.yaml` on iOS and Android. The file export also needs a native share-sheet check on each platform.

## Deployment

> **Release checklist:** [`RELEASE.md`](RELEASE.md) tracks EAS project
> linking, store assets (`store-assets/`), account/credential setup and
> the exact build + submit commands for Google Play and the App Store.

Production origin: **`https://cineyar.altctrlai.com`**. The web app and the API routes share this origin; native builds call the same host.

1. Deploy the Expo Router server and API routes (EAS Hosting, Vercel, or any `expo-server` adapter):

   ```bash
   npx expo export -p web
   eas deploy
   ```

2. Point native builds at the deployed server with the router `origin` (or `EXPO_PUBLIC_API_URL=https://cineyar.altctrlai.com`).

3. Register the production origin with Neon Auth:

   ```bash
   neon neon-auth domain add https://cineyar.altctrlai.com
   ```

   Set the same value for `EXPO_PUBLIC_APP_ORIGIN`; it is sent as the auth request `origin` on native.

4. Set `DATABASE_URL`, the Neon Auth variables, `TMDB_API_KEY` and `OPENROUTER_API_KEY` in the hosting provider.

5. Map the custom domain in EAS Hosting and confirm TLS. Static files live in `public/`; this is where `.well-known/apple-app-site-association` and `.well-known/assetlinks.json` belong for HTTPS app links.

6. Configure Expo Update once, then ship JS fixes without a store review:

   ```bash
   npx eas-cli@latest update:configure   # writes updates.url and runtimeVersion
   npx eas-cli@latest update --channel production
   ```

   `app.json` already sets `runtimeVersion` (`appVersion`) and `expo-updates` is installed. Until `updates.url` is written by `update:configure`, OTA updates are disabled and the embedded bundle is used.

7. Build and submit:

   ```bash
   npx eas-cli@latest build --profile production --platform ios
   npx eas-cli@latest build --profile production --platform android
   npx eas-cli@latest submit --profile production
   ```

### Production environment checklist

| Variable | Production value |
| --- | --- |
| `EXPO_PUBLIC_APP_ORIGIN` | `https://cineyar.altctrlai.com` (auth origin) |
| `EXPO_PUBLIC_API_URL` | `https://cineyar.altctrlai.com` (no trailing slash) |
| `OPENROUTER_SITE_URL` | `https://cineyar.altctrlai.com` |
| `EXPO_PUBLIC_NEON_AUTH_URL` | Neon Auth base URL, not the app origin |
| `NEON_AUTH_BASE_URL` | Neon Auth base URL (server only) |
| `NEON_AUTH_JWKS_URL` | Branch JWKS URL (server only) |
| `ADMIN_USER_IDS` | Comma-separated user ids allowed to read the report queue |

`EXPO_PUBLIC_*` values are embedded at build time. Changing the origin requires a new native build (or an OTA update if only JS changed), so set them before the first production build.

### Operations

- Point liveness checks at `GET /api/health/live` and readiness/uptime monitors at `GET /api/health`; readiness returns `503` when the database or a required server env var is missing. Both are cached and rate-limited.
- Run `npm run cleanup` daily to prune rate-limit windows, old AI usage and expired deletion audit rows while keeping pending deletion tombstones.
- Run `node --env-file=.env.local scripts/send-release-reminders.mjs` daily so reminders are created for users who do not open the app. The Notifications screen also materializes due reminders on demand.
- Run `node --env-file=.env.local scripts/retry-account-deletions.mjs` daily to retry pending Neon Auth identity deletions with exponential backoff; the scheduled maintenance workflow runs these jobs together.
- Load-test staging (never production) with `k6 run -e BASE_URL=https://staging.cineyar.altctrlai.com scripts/load/k6-smoke.js`.
- Keep staging isolated: a Neon staging branch with its own Auth URL/trusted origin, a separate Upstash Redis database, a staging domain (`staging.cineyar.altctrlai.com`) and preview EAS environment variables. Never point `preview` builds at production auth or API origins (`npm run verify:release` guards this).
- Server routes log one JSON line per event with a request id on failure. Pipe stdout to your host’s log drain and alert on 5xx rate and AI spend.
- The review write, like toggle and TV progress paths are transactional; keep new writes in one statement/transaction rather than a sequence of queries.

### Auth and email

- Add `https://cineyar.altctrlai.com` to the Neon Auth trusted origins; otherwise auth requests from the app are rejected.
- Password-reset and verification emails must link back to the production origin.
- If you send auth email through SMTP, configure SPF, DKIM and DMARC for the sending domain.

### HTTPS app links (optional, before store submission)

To open `https://cineyar.altctrlai.com/movie/123` in the native app:

- iOS: add `applinks:cineyar.altctrlai.com` to `ios.associatedDomains` and host `/.well-known/apple-app-site-association` with `appID` = `<TEAM_ID>.com.juhenza.cineyra`.
- Android: add an `intentFilters` entry with `autoVerify: true` for host `cineyar.altctrlai.com`, and host `/.well-known/assetlinks.json` with the release SHA-256 certificate fingerprint.

Both files depend on values you only get after creating the Apple/Google signing credentials, so do this after the first production build.

## Notes

- **Email verification is enforced on the current Neon Auth branch.** Sign-up creates the user but returns no session until the address is verified. Neon Auth sends through Reloop SMTP (`smtp.reloop.sh:587`) from `notifications@cineyra.altctrlai.com`, a verified Reloop domain. Keep `EXPO_PUBLIC_APP_ORIGIN` and the production origin in Neon Auth's trusted domains so verification and reset links resolve. The app detects the unverified state and shows a verification card that accepts either the emailed code (OTP branches) or the verification link. `npm run test:p0` marks its throwaway test users verified directly so the API can be exercised.
- Password reset is available from the sign-in screen (`/forgot-password`): it emails a 6-digit code, and `/reset-password` accepts that code with a new password. Old reset links still work through `?token=`. Sign-in accepts an email address or a profile username; username sign-in goes through `POST /api/auth/sign-in` so the account email is never exposed.
- Managed Better Auth sessions last 15 minutes per JWT; the app refreshes them through the SDK client.
- Poster and backdrop images come from `image.tmdb.org`. This product uses the TMDB API but is not endorsed or certified by TMDB. The in-app About/legal screens carry the notice; add the official TMDB logo asset before store submission.
- The legal contact addresses live in `src/constants/legal.ts`. Replace them with monitored inboxes before submitting.
- AI requests are capped per user per day and per hour. Adjust the limits in `src/server/rate-limit.ts` call sites if usage grows.
