# Cineyra share links and installation handoff

Canonical URLs (production domain already used by the app):
- https://cineyar.altctrlai.com/s/movie/550
- https://cineyar.altctrlai.com/s/tv/1399
- https://cineyar.altctrlai.com/s/review/123

Installed Android/iOS builds route these to the exact screen. Direct /movie, /tv and /review paths remain supported. Only these content paths are claimed; legal and account pages remain browser-accessible. Vercel serves a small fallback HTML page for /s links, with no review content, no analytics and no automatic redirects. Android passes the destination in Google Play Install Referrer. The native module is autolinked from modules/ and consumes the referral once, on a Home first launch, within seven days of install. Transient failures retry on a later process launch. Sideloads and other stores do not provide Play referral data.

iOS: Universal Links open installed apps. Apple does not expose an arbitrary App Store install referrer. The fallback page offers a user-initiated copy and instructions to reopen the original link or paste it into Home > Open a shared link. This is explicit, deterministic recovery, not automatic deferred linking. No fingerprinting or unsolicited clipboard reads.

## Required deployment
1. Set Vercel server environment APPLE_APP_ID_PREFIX to the actual signed application's application-identifier prefix (usually the 10-character Apple Team ID), and APPLE_APP_STORE_ID to the numeric App Store Connect ID when available. The AASA endpoint intentionally returns 503 until configured; no fabricated identifiers are shipped.
2. Verify the existing assetlinks.json fingerprints against Play Console > App integrity > App signing key certificate. Remove any obsolete/non-production fingerprints after checking which builds need association. Deploy Vercel before publishing native builds.
3. Confirm both /.well-known/assetlinks.json and /.well-known/apple-app-site-association return HTTP 200, application/json, no redirects. Check Apple CDN association after deployment. Verify the fallback page and both store buttons on actual devices.
4. Build new Android and iOS binaries; native module and intent-filter changes are not OTA-only changes. Coordinate runtime version bump with the release owner before publishing any OTA updates. Run expo prebuild, Android Gradle compile and iOS release build.
5. Verify installed cold/warm links in Messages, browsers and WhatsApp; fresh install via a Play testing track with referrer (not adb); repeated launch; malformed inputs; deleted/private/blocked reviews; signed-out and account-switch behavior. On iOS test fresh install then original-link reopen and explicit paste recovery.

Android commands:
```sh
adb shell pm verify-app-links --re-verify com.juhenza.cineyra
adb shell pm get-app-links com.juhenza.cineyra
adb shell am start -a android.intent.action.VIEW -d 'https://cineyar.altctrlai.com/s/movie/550'
```

The existing server-side community visibility function is used for review lookups, and browser metadata is generic. Review IDs are identifiers, not access tokens. There is no database migration or paid attribution service.
