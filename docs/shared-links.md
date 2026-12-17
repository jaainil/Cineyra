# Cineyra shared links

Canonical URLs: https://cineyar.altctrlai.com/share/movie/550, /share/tv/1399, /share/review/123 (examples only). The existing domain spelling is intentional. Movie and TV IDs are TMDB IDs; review IDs are community review IDs. The review endpoint uses the existing viewer-aware moderation / profile visibility / blocking predicate, returns 404 when inaccessible, and does not cache viewer-specific data. Shares contain no private review body.

## Deployment

1. Deploy the web/API branch on Vercel before releasing native binaries. The /share route is a minimal install/open page on web; the rest of the existing Expo web/API application is intentionally retained. Existing assetlinks.json and Android intent filter are preserved.
2. For iOS, configure Vercel build environment variables APPLE_TEAM_ID (10-character Apple developer team ID) and EXPO_PUBLIC_APP_STORE_ID (numeric App Store Connect app ID). The build generates the extensionless AASA file; no placeholder identity is published. Confirm the HTTPS association URL returns 200, application/json and no redirect. The associatedDomains entitlement already exists in app.json; configure Apple signing and rebuild. Until these real credentials exist, verified iOS Universal Links and the iOS store button are not operational.
3. Build a new Android binary with EAS (not an OTA-only update) to include the local Install Referrer module. Deploy to a Play testing track first. Existing binaries safely lack the optional native module. Review runtimeVersion / release version before distributing native changes.
4. Android deferred flow: landing page Play Store button carries an encoded, validated share URL in the referrer parameter. The fresh Play install reads it on initial home launch, consumes it once in SecureStore, and opens the exact target. A direct launch link or navigation away from home wins. Organic, sideloaded, stale or unsupported installs fall back to ordinary navigation. No advertising SDK or device fingerprinting.
5. iOS deferred flow: no automatic App Store referrer equivalent is implemented. Users reopen the original link after installing, or copy it and paste via the home screen link icon. This is explicit deferred handoff, not silent attribution. No clipboard background read.

## Verification checklist

- Run npm test, npm run lint, npx tsc --noEmit and npx expo-doctor. Build Android and iOS development/production binaries.
- Verify association endpoints and actual certificate fingerprint using Play Console. Check adb shell pm get-app-links com.juhenza.cineyra.
- With app installed, tap a real HTTPS shared movie, TV series and review in another app; test cold start and warm start. Validate back navigation and auth verification/reset links.
- Without app, open a share URL in Chrome and Safari; verify landing and store links. Install Android via actual Google Play referrer link, launch once, confirm exact content, restart and confirm no repeat.
- On iOS, after actual App Store/TestFlight install, reopen original link or use paste fallback. Test Universal Links from Messages or Notes (same-domain Safari taps can remain in browser).
- Test missing, private, moderated and blocked review; compare signed-out and signed-in viewers; verify review endpoint 404 and no-store. Verify likes, share, deletion, and home link entry.
- Test malformed/oversized IDs and external URLs; verify no open redirect. Sideloaded / organic installs should not navigate unexpectedly.
