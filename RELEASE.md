# Cineyra — release checklist (EAS build & store submission)

The repo contains app config, EAS profiles, store assets and listing copy.
Complete the verification and account steps below before submitting a build.

Status key: ✅ done in repo · ⚠️ needs you · ⛔ blocker

## 0. Production backend and release checks

`https://cineyar.altctrlai.com/api/health` and all four listing legal pages
returned **200** on 6 Dec 2026. Production native builds use this origin.
Repeat these checks against the version being released:

1. Run `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run test:web`,
   `npx expo-doctor` and `npm audit --omit=dev`.
2. Validate migrations on a staging Neon branch using its direct
   connection before applying them to production. Use the existing
   `npm run migrate` command with the environment pointed at the intended
   branch. Migration `0008_pending_account_deletions.sql` keeps incomplete
   identity removals blocked when operational cleanup runs. The privacy
   support owner should follow up on `public.account_deletions` records
   where `auth_deleted = false`.
3. On signed preview builds, run through verified email sign-up,
   password reset, library changes, offline/reconnect, account export
   and account deletion with a disposable staging account. Check
   VoiceOver/TalkBack, larger device text, and the camera, photo picker
   and reminders on devices. Use the updated app build for store captures.
4. Verify `/api/health` and the listing legal URLs again after deployment.
   Confirm review access in both store consoles for features requiring
   an account.

### Restoring the production origin if it fails

**Recommended host: Vercel** (repo is already configured — verified
locally that the Expo Vercel adapter serves the site and API routes):

1. Log in / link the project (one time):
   ```bash
   npx vercel login
   npx vercel link        # creates/links the Vercel project; Node 22+ via package.json engines
   ```
   The repo already contains `api/index.ts` (expo-server Vercel
   adapter) and `vercel.json` (build `npx expo export -p web`, output
   `dist/client`, function bundles `dist/server/**`, 60 s timeout).
2. Add Production environment variables in the Vercel dashboard
   (Settings → Environment Variables) — values are in `.env.local`:
   `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL`,
   `NEON_AUTH_JWKS_URL`, `EXPO_PUBLIC_NEON_AUTH_URL`,
   `EXPO_PUBLIC_APP_ORIGIN=https://cineyar.altctrlai.com`,
   `EXPO_PUBLIC_API_URL=https://cineyar.altctrlai.com`,
   `OPENROUTER_SITE_URL=https://cineyar.altctrlai.com`,
   `TMDB_API_KEY`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`,
   `OPENROUTER_EMBED_MODEL`, `OPENROUTER_RERANK_MODEL`,
   `ADMIN_USER_IDS`, plus optional `NEON_AI_GATEWAY_*`,
   `EXPO_PUBLIC_SENTRY_DSN`.
   (Inspect locally: `sed -E 's/=.*/=***/' .env.local`)
3. Deploy:
   ```bash
   npx vercel deploy --prod
   ```
4. Attach the custom domain **cineyar.altctrlai.com** in Vercel
   (Settings → Domains) and point DNS at your registrar for
   `altctrlai.com` to it (Vercel shows the exact CNAME/A records;
   TLS is automatic). Remove the domain from the old host first if
   it is still attached there.
5. Confirm `GET https://cineyar.altctrlai.com/api/health` returns 200.
6. Neon Auth trusted origin `https://cineyar.altctrlai.com` is **already
   configured** on the production branch (verified via Neon MCP,
   `get_neon_auth_config`: `trusted_origins` includes it, email
   verification required, Reloop SMTP sender
   `notifications@cineyra.altctrlai.com`). Just confirm
   verification/reset emails link to this origin.
7. Confirm the legal URLs used in the listing are live:
   https://cineyar.altctrlai.com/legal/privacy (privacy policy),
   https://cineyar.altctrlai.com/legal/terms (terms),
   https://cineyar.altctrlai.com/legal/about (support),
   https://cineyar.altctrlai.com/legal/delete-account (account deletion —
   paste this into Play Console's account deletion URL field)

Notes: the Expo Vercel adapter is marked experimental in Expo's docs
(it is the documented third-party path; verified working here for SSR
+ API routes). Vercel function timeout is set to 60 s — the AI ticket
routes are the heaviest; raise/confirm on your plan if they time out.
The daily scripts (`cleanup`, `send-release-reminders`) are plain Node
scripts — run them from GitHub Actions/cron with `DATABASE_URL` as a
secret; release reminders also materialize in-app on open.

## 1. ✅ EAS project linked

- Expo project created and linked under account `juhenza`:
  `@juhenza/cineyra` (`extra.eas.projectId` + `owner` in `app.json`).
- Expo Update configured: `updates.url` set; `runtimeVersion` is
  `appVersion`; channels wired in `eas.json`
  (`development` / `preview` / `production`). Ship JS-only fixes with
  `npx eas-cli@latest update --channel production` after a production
  binary exists.
- Profiles: `development`, `development-simulator`, `preview`
  (internal, Android `.apk`), `production` (store, Android `.aab`,
  remote auto-increment versioning, Node pinned).

## 2. ⚠️ Accounts to create (only you can do these)

- **Google Play:** create a Play Developer account ($25 one-time,
  identity + payments profile) at
  https://play.google.com/apps/publish/signup
- **Apple:** join the Apple Developer Program ($99/year) at
  https://developer.apple.com/programs — needed for any iOS build/submit.

## 3. ✅ Google Play Console app + listing (account side done 5 Dec 2026)

- ✅ Play Console app created with package `com.juhenza.cineyra`.
- ✅ Google service-account key (fixed 11 Dec 2026): the original
  *"Google Service Account Keys cannot be set up in --non-interactive
  mode"* error was because no key was assigned in Expo Credentials at
  all (and no saved key existed). Created a **universal** service
  account for all Juhenza apps: GCP project `juhenza-play-submit`
  (Google Play Android Developer API enabled) → service account
  `expo-play-submit@juhenza-play-submit.iam.gserviceaccount.com` →
  invited in Play Console **Users and permissions** as account Admin
  (Active; covers current and future apps — scope it down per-app in
  that list if desired) → JSON key uploaded to Expo dashboard →
  Credentials → Android → `com.juhenza.cineyra` → **Google service
  account key for Expo Submit** (saved at Expo account level; for a
  future app pick it via *Choose saved key* in that app's Android
  credentials). Verified end-to-end: build 8 → Internal and build 9 →
  Production both submitted via `eas submit`.
  `eas.json` keeps `submit.production.android.track: "internal"` on
  purpose — to submit straight to Production, temporarily set the
  track to `production` (as done for build 9) or submit to Internal
  and promote in the Console. Cleanup (11 Dec 2026): the older SA
  invite (`google-play-console-account@expo-516817…`) was removed
  from Play Console Users and permissions, and the GCP projects
  `expo-516817` (its home), `cineyra-play-submit` (dormant, created
  during setup) and `n8nj-514314` (empty) were shut down — scheduled
  for permanent deletion on 10 Jan 2027 (recoverable until then via
  Resource Manager). Only `juhenza-play-submit` remains.
- ✅ Store listing, policy sections and Production release submitted:
  submission #1 (1.0.0 (6), 6 Dec) was withdrawn on 11 Dec 2026 and
  replaced by **submission #3 (11 Dec 2026, 5:31 PM): Production
  1.0.0 versionCode 9 (commit `0668a61`) + Store Listing + App
  Content + Store settings — In review** (178 countries, full
  rollout; Managed publishing is OFF, so it auto-publishes on
  approval). Listing copy/assets live in
  [`store-assets/LISTING.md`](store-assets/LISTING.md); the listing
  and every App content declaration from submission #1 were carried
  over into #3 unchanged.

Original setup steps, for reference if a second app/key is ever needed:

1. **Create app**: name `Cineyra`, language English (US), app (not
   game), free. Package name must be exactly `com.juhenza.cineyra`
   (already in `app.json`) — it is locked by the first upload.
2. **Store listing**: copy text from
   [`store-assets/LISTING.md`](store-assets/LISTING.md); upload
   `store-assets/play/icon-512.png`,
   `store-assets/play/feature-graphic-1024x500.png`, and screenshots
   from `store-assets/play/mockups/` (or `play/screenshots/`).
3. **Policy sections**: App access (no login needed — state that),
   Ads = none, Data safety + Content rating + Target audience drafts
   are in LISTING.md; photo-permission declaration for ticket scanning.
4. **Service account key for `eas submit`** (follow
   https://expo.fyi/creating-google-service-account):
   Google Cloud → create project → enable Google Play Android Developer
   API → create service account → JSON key → in Play Console
   **Users and permissions** invite that service account with
   "Release manager" (or Admin) rights for Cineyra.
   Upload the key to Expo: dashboard → your project → **Credentials →
   Android → com.juhenza.cineyra → Google service account key for
   Expo Submit → Add**, or run
   `npx eas-cli@latest credentials --platform android`.
   **Never commit the JSON key** (`.gitignore` now covers
   `*service-account*.json`).

## 4. ⚠️ App Store Connect app (iOS) — pending Apple Developer membership

No Apple Developer membership yet (confirmed 5 Dec 2026). Every
non-interactive iOS build fails fast with *"Credentials are not set
up. Run this command again in interactive mode"* — most recently the
Expo Workflow production build `2d418e2e` on 6 Dec 2026 (initiated by
the GitHub App on push to `master`; the Android build from the same
push was unaffected). No flag, env var, or local `credentials.json`
can bypass this: generating the Apple Distribution Certificate +
provisioning profile requires signing in to an Apple Developer
Program account with 2FA, which only works in a real terminal.
Until then the `build_ios` job is commented out in
`.eas/workflows/deploy-to-production.yml` so master pushes don't
keep failing (and burning remote build numbers) on iOS. That
workflow is build-only (no store submit, no OTA publish) — see §6.5.

Once you have joined the program, run this one time **in your own
terminal** (not via an agent, CI, or `--non-interactive`):

```bash
npx eas-cli@latest build --platform ios --profile production
# interactive: sign in with your Apple ID, approve 2FA, and let EAS
# generate the distribution certificate + provisioning profile;
# they are stored on Expo servers ("remote" credentials) and reused
# by every later non-interactive/workflow build.
# Verify afterwards: npx eas-cli@latest credentials --platform ios
```

Then uncomment `build_ios` in `deploy-to-production.yml` and push.
It only builds — submitting to App Store Connect stays a manual
`eas submit` step (§6).

Then proceed:

1. Create the app record (or let `eas submit` create it on first
   submission): Cineyra, English (US), bundle ID
   `com.juhenza.cineyra`, SKU `cineyra`.
2. Note the numeric **App Store Connect App ID** and your Apple Team
   ID, then add them to `eas.json → submit.production.ios`
   (`ascAppId`, `appleTeamId`; optional `appleId` / `ascApiKeyPath`).
3. Replace the placeholder review phone in
   `store-assets/store.config.json` (`apple.review.phone`) with a real
   monitored number.
4. Privacy nutrition labels: mirror the Data safety draft in
   LISTING.md. No tracking → no ATT prompt needed.

## 5. ✅ Build (after steps 2–3 for credentials)

```bash
# Android production (.aab; managed keystore generated on Expo servers on first build)
npx eas-cli@latest build --platform android --profile production

# iOS production (.ipa; prompts for Apple sign-in on first build)
npx eas-cli@latest build --platform ios --profile production

# Preview APK for device testing (no store accounts needed)
npx eas-cli@latest build --platform android --profile preview
```

Versioning is remote (`appVersionSource: remote` + `autoIncrement`),
so builds just keep incrementing — do not hand-edit `versionCode` /
`buildNumber`. Both fields were removed from `app.json`: with a
remote version source they are ignored (EAS warned about
`ios.buildNumber` on every build), and the remote values are already
initialized/incrementing server-side.

## 6. ⚠️ Submit

```bash
# Google Play — first upload goes to the Internal testing track (eas.json)
npx eas-cli@latest submit --platform android --profile production

# App Store — uploads the build to App Store Connect
npx eas-cli@latest submit --platform ios --profile production
```

- **Play:** after the first upload completes the listing/policy tasks
  in the Console, create a Production release from the internal build
  (or change `submit.production.android.track` to `production` and
  re-submit the same build). Answer the review questions; expect
  1–7 days for first review. Also complete account-deletion URL
  requirements (in-app deletion exists — declare it).
- **iOS:** after the build processes in App Store Connect, push the
  listing metadata:
  ```bash
  npx eas-cli@latest metadata:push   # uses store-assets/store.config.json
  ```
  Upload screenshots from `store-assets/apple/iphone/mockups/` and
  `store-assets/apple/ipad/mockups/` (iPad set is required because
  `ios.supportsTablet` is true), complete the age-rating questionnaire
  (draft in store.config.json `apple.advisory`), set pricing
  (Free), and submit for review. Manual release is configured
  (`automaticRelease: false`) — release from App Store Connect after
  approval.
- Optional automation: `.eas/workflows/` submit jobs (see Expo docs)
  once `EXPO_TOKEN` and credentials are in place.

## 6.5 Release automation — Expo Workflows (`.eas/workflows/`)

CI/CD designed for React Native: Expo Workflows run on Expo
infrastructure (no self-hosted runners, no `EXPO_TOKEN` to manage for
GitHub-triggered runs). All files below pass
`eas workflow:validate`.

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `deploy-to-production.yml` | Push to `master` | **Build only — no publishing:** fingerprints native code → if a matching production build already exists, skips; otherwise builds Android (and iOS, once credentials exist) production. Nothing is submitted to the stores and no OTA update is published from automation; submit/publish manually with `eas submit` / `eas update` (§6) after reviewing the build |
| `publish-preview-update.yml` | Push to any non-`master` branch | Publishes an Expo Update preview to a branch named after the git branch, for team testing in dev/preview builds |
| `create-development-builds.yml` | Manual only | Builds Android dev + iOS Simulator dev builds on demand |

**One-time activation (push triggers):** link the GitHub repository in
the Expo dashboard — project **Settings → GitHub → Connect**
(`jaainil/Cineyra`). Until linked, run any workflow manually:

```bash
npx eas-cli@latest workflow:run .eas/workflows/deploy-to-production.yml
npx eas-cli@latest workflow:run .eas/workflows/create-development-builds.yml
# or: npm run workflow:deploy-prod / npm run workflow:dev-builds
```

Notes:

- The iOS build job in `deploy-to-production.yml` is commented out
  until the one-time interactive iOS credential setup (§4) is done —
  workflow runs are non-interactive and cannot create Apple
  credentials. After that setup, uncomment `build_ios`; the Android
  build job is unaffected either way. There are deliberately no
  submit/update jobs in this workflow — automation only builds.
- Web hosting is on Vercel (§0), so there is deliberately no
  EAS-Hosting `deploy` workflow — Vercel deploys via its Git
  integration / `vercel deploy --prod` instead.
- Existing GitHub Actions CI (`.github/workflows/ci.yml`) still gates
  every PR/push with typecheck, lint, tests, doctor and bundle exports;
  Expo Workflows handle production builds after that (build only —
  no submit/OTA publishing in automation; see table above).
- Skip a run with `[eas skip]` in the commit message.

## 7. HTTPS app links

- ✅ Android done (11 Dec 2026): `public/.well-known/assetlinks.json`
  is live at https://cineyar.altctrlai.com/.well-known/assetlinks.json
  (200, `application/json`) with the Play App Signing + classical +
  post-quantum + upload SHA-256 fingerprints from Play Console →
  Protected with Play → Play Store protection → Manage Play app
  signing → Digital Asset Links JSON. Google's Digital Asset Links
  API verifies `linked: true` for `com.juhenza.cineyra`. This fixes
  the 9 Dec Play Console "deep link may be failing" notification.
- ⏳ iOS pending Apple Developer membership (§4): fill the Team ID in
  [`store-assets/well-known/apple-app-site-association.template`](store-assets/well-known/apple-app-site-association.template)
  and host it at `/.well-known/apple-app-site-association` once a
  Team ID exists. Details: [`store-assets/well-known/README.md`](store-assets/well-known/README.md).

## 8. Store assets — how they were made

```bash
npm run store:capture   # local web export + Playwright captures (real app screens)
npm run store:assets    # PIL posters, feature graphic, Play icon, raw sets
npm run store:mockups   # iPhone-frame device posters (mobile-app skill template)
npm run store:icons     # icon/splash/adaptive-icon regeneration
```

The `mobile-app` skill was installed with
`npx skillfish add ali-heydari-1989/opendesignwithlogin mobile-app`
(global `~/.opencode/skills/mobile-app`); its seed device frame is
adapted in `store-assets/mockup-template/index.html` with Cineyra
tokens and real app captures inside the screen.

## 9. Repo-side verification (run before every release build)

```bash
npx tsc --noEmit
npm run lint
npm test
npx expo-doctor
npx expo export --platform ios --platform android --platform web
npm run doctor        # alias of expo-doctor
```
