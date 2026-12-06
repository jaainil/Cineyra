# Cineyra on F-Droid

`com.juhenza.cineyra.yml` is a ready-to-submit F-Droid metadata file.
Submit it through the [fdroiddata RFD process](https://codeberg.org/fdroid/fdroiddata/issues)
(open an issue titled "Request for packaging: Cineyra" and attach the file,
or prepare a merge request against `metadata/com.juhenza.cineyra.yml`).

## Why the anti-features

- **NonFreeNet** — core features need Cineyra's servers: account sync
  (Neon-hosted Postgres + auth), catalogue data from TMDB, and optional
  AI features processed via OpenRouter. Browsing and the bundled offline
  catalogue work without an account or network.
- **Tracking** — crash/error reports are sent to a self-hosted Bugsink
  (Sentry-compatible) instance (`src/lib/telemetry.ts`, `sendDefaultPii: false`,
  no tracing/replay). There are no ad SDKs and no advertising ID. If error
  reporting is ever made opt-in/off by default for F-Droid builds, the
  `Tracking` anti-feature can be dropped.

## Blockers to resolve before submitting

1. **License file is still the stock Expo template.** The repo-root
   `LICENSE` is the unmodified Expo scaffold license (MIT, © 650
   Industries). Replace it with Cineyra's own license text/attribution
   first — F-Droid reviewers will reject the metadata until the license
   file matches the project. The YAML above declares `MIT` to match the
   file currently in the repo.
2. **Reproducible build path.** F-Droid builds apps from source; EAS cloud
   builds cannot be reproduced there. Provide a documented local build:
   `npx expo prebuild` (CNG — `ios/`/`android/` are generated) followed by
   a Gradle release build with pinned Expo SDK 58 dependencies, plus the
   public `EXPO_PUBLIC_*` values needed at build time (auth URL, app
   origin, API URL — see `../LISTING.md` declarations and `.env.example`
   for names only). Expect the F-Droid build server to need adjustments
   (network-disabled dependency fetch is not possible for npm, so the
   build must vendor or use the standard offline Gradle flow F-Droid
   allows for Expo/React Native apps).
3. **Screenshots.** After acceptance, add `phoneScreenshots:` entries
   pointing at hosted images. Ready-made 1080×1920 captures live in
   `../play/screenshots/` (exact UI) and `../play/mockups/` (framed).
4. **Icon.** `../play/icon-512.png` (512×512) is ready; F-Droid prefers
   the adaptive-icon foreground at 512×512 — `android-icon-foreground.png`
   in `assets/images/` also works.

## Field notes

| Field | Value / limit check |
| --- | --- |
| Name | `Cineyra` |
| Summary | 89/120 chars |
| Description | same master copy as the other stores, plus the "Open source and privacy" paragraph; under F-Droid's 4,000-char limit |
| Categories | `Entertainment` (valid F-Droid category) |
| License | `MIT` (see blocker 1) |
| Author | JUHENZA PRIVATE LIMITED · support@altctrlai.com |
