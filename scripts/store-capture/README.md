# Store captures

`stills.mjs` and `footage.mjs` photograph and record the current app, filled with fictional demo data from
`demo_server.py`. Steps: [`store-assets/app-store/README.md`](../../store-assets/app-store/README.md#rebuild).
Nothing here touches production.

## Checking against a real Android build

`patch_apk.sh` turns a store AAB into a capture-only APK that talks to the demo server (needs `bundletool` and
`apktool` jars). Never distribute that APK.

```bash
BUNDLETOOL=bundletool.jar APKTOOL=apktool.jar scripts/store-capture/patch_apk.sh app.aab capture.apk
python3 scripts/store-capture/demo_server.py
adb install capture.apk && adb reverse tcp:8787 tcp:8787   # then sign in with any email and password
```
