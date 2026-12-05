# Cineyra — release checklist (EAS build & store submission)

Everything that can be prepared in the repo is done: app config, icons,
EAS profiles, store assets and listing copy. The remaining steps need
your store accounts and credentials — follow them in order.

Status key: ✅ done in repo · ⚠️ needs you · ⛔ blocker

## 0. ⛔ Production backend is down — fix before submitting

`https://cineyar.altctrlai.com` currently returns **503 "Site not
available"** (checked 5 Dec 2026), and `/api/health` is unreachable.
Native production builds point at this origin
(`EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_APP_ORIGIN` in `eas.json`), so
store reviewers would hit a broken sign-in/API. Offline catalogue
browsing would still work, but do not submit until fixed:

1. Redeploy the Expo Router web/API app to the production host
   (EAS Hosting `eas deploy` or your previous hosting setup — see the
   Deployment section of README.md).
2. Set server envs on the host: `DATABASE_URL`, `NEON_AUTH_BASE_URL`,
   `NEON_AUTH_JWKS_URL`, `EXPO_PUBLIC_NEON_AUTH_URL`, `TMDB_API_KEY`,
   `OPENROUTER_API_KEY`, `ADMIN_USER_IDS`. Confirm `GET /api/health`
   returns 200.
3. In Neon Auth, add trusted origin `https://cineyar.altctrlai.com`
   (`neon neon-auth domain add https://cineyar.altctrlai.com`) and make
   sure verification/reset emails link to this origin.
4. Confirm the privacy policy URL used in the listing is live:
   https://cineyar.altctrlai.com/legal/privacy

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

## 3. ⚠️ Google Play Console app + listing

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

## 4. ⚠️ App Store Connect app (iOS)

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
`buildNumber`.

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

## 7. HTTPS app links (after first signed builds)

Follow [`store-assets/well-known/README.md`](store-assets/well-known/README.md)
to fill the fingerprint/Team ID templates and host
`/.well-known/assetlinks.json` + `apple-app-site-association`.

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
