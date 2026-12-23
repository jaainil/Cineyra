# Re-capturing the store screenshots

The phones in the store screenshots show the real app, filled with fictional
demo data. Nothing here touches production.

1. Make a capture-only APK from a store AAB (needs `bundletool` and `apktool` jars):

   ```bash
   BUNDLETOOL=bundletool.jar APKTOOL=apktool.jar \
     scripts/store-capture/patch_apk.sh app.aab capture.apk
   ```

   It rewrites only the backend URLs, allows cleartext and turns OTA updates off.
   Never distribute this APK.
2. Start the demo backend: `python3 scripts/store-capture/demo_server.py`
3. On a 1080x2400 emulator: `adb install capture.apk && adb reverse tcp:8787 tcp:8787`
4. Sign in with any email and password, then save screenshots with
   `adb exec-out screencap -p > store-assets/captures/<name>.png`:
   `home`, `library` (Watched tab), `profile`, `mood` (Mood Match with moods
   picked), `calendar` (a release day selected), `reel`, `discover`.
5. `npm run store:assets`

Demo release dates are relative to today, so the calendar is never empty. A few
crops in `generate-store-assets.py` (widget posters) assume the current screen
layouts; check the contact sheets after capturing.
