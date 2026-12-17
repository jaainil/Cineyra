# HTTPS app links (`.well-known`)

Status (11 Dec 2026): **Android live** — `public/.well-known/assetlinks.json`
is hosted at `https://cineyar.altctrlai.com/.well-known/assetlinks.json`
(fingerprints copied from Play Console → Protected with Play → Play Store
protection → Manage Play app signing → Digital Asset Links JSON + classical /
post-quantum / upload key SHA-256s; this fixes the 9 Dec Play Console
"deep link may be failing" notification). **iOS pending** — no Apple
Developer Team ID yet (see RELEASE.md §4), so
`apple-app-site-association` is still only a template.

`app.json` already declares the intent:
- iOS: `associatedDomains: ["applinks:cineyar.altctrlai.com"]`
- Android: `intentFilters` VIEW/HTTPS for `cineyar.altctrlai.com` with `autoVerify: true`

The two files below must be hosted at
`https://cineyar.altctrlai.com/.well-known/assetlinks.json` and
`https://cineyar.altctrlai.com/.well-known/apple-app-site-association`
once signing credentials exist (they cannot be completed before the
first signed production build):

1. Build Android production with EAS (managed keystore). The release
   SHA-256 fingerprint is shown by `npx eas-cli@latest credentials`
   (Android → production → keystore) and in Play Console under
   **Setup → App signing** (after the first upload, use the
   Play App Signing SHA-256).
2. Replace `REPLACE_WITH_RELEASE_SHA256_FINGERPRINT` in
   `assetlinks.json.template`, save it (without `.template`) into the
   server's `public/.well-known/` folder, and redeploy the API/static
   origin. Verify with
   https://developers.google.com/digital-asset-links/tools/testerror
3. For iOS, replace `REPLACE_WITH_APPLE_TEAM_ID` with the Apple
   Developer Team ID (`eas credentials` iOS, or App Store Connect →
   Membership). Host `apple-app-site-association` with
   `Content-Type: application/json`, no redirect, over HTTPS.
4. Until both files are live and valid, the app still works — links
   simply open in the browser instead of the app. Do not ship the
   placeholder fingerprints.
