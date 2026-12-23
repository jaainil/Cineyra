#!/usr/bin/env bash
# Turn a store AAB into a capture-only APK that talks to demo_server.py.
# Only the backend URLs, cleartext and OTA updates change; the UI is the AAB's.
#
#   BUNDLETOOL=bundletool.jar APKTOOL=apktool.jar scripts/store-capture/patch_apk.sh app.aab out.apk
#
# Needs: JAVA_HOME (17+), ANDROID_HOME with build-tools.
set -euo pipefail
aab=$(realpath "$1"); out=$(realpath -m "$2")
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
java="${JAVA_HOME:?}/bin/java"
tools=$(ls -d "${ANDROID_HOME:?}"/build-tools/* | sort -V | tail -1)

"$java" -jar "${BUNDLETOOL:?}" build-apks --bundle="$aab" --output="$work/app.apks" --mode=universal >/dev/null 2>&1
unzip -q "$work/app.apks" universal.apk -d "$work"
"$java" -jar "${APKTOOL:?}" d -s -f -o "$work/src" "$work/universal.apk" >/dev/null

python3 -I - "$work/src" <<'PY'
import re, sys
from pathlib import Path
src = Path(sys.argv[1])
bundle = src / "assets/index.android.bundle"
data = bundle.read_bytes()

def swap(old: bytes, new: bytes) -> None:
    global data
    assert len(old) == len(new), (old, new)  # Hermes string table: lengths must not change
    assert old in data, old
    data = data.replace(old, new)

swap(b"https://cineyar.altctrlai.com", b"http://localhost:8787/demoapi")
auth = re.search(rb"https://ep-[a-z0-9\-]+\.neonauth\.[a-z0-9.\-]+\.neon\.tech/neondb/auth", data)[0]
prefix = b"http://localhost:8787/auth/"
swap(auth, prefix + b"x" * (len(auth) - len(prefix)))
swap(b"https://image.tmdb.org/t/p", b"http://localhost:8787/t/pp")
bundle.write_bytes(data)

manifest = src / "AndroidManifest.xml"
text = manifest.read_text()
text = text.replace("<application ", '<application android:usesCleartextTraffic="true" ', 1)
text = text.replace('expo.modules.updates.ENABLED" android:value="true"', 'expo.modules.updates.ENABLED" android:value="false"')
manifest.write_text(text)
PY

"$java" -jar "$APKTOOL" b "$work/src" -o "$work/unsigned.apk" >/dev/null
"$tools/zipalign" -f -p 4 "$work/unsigned.apk" "$work/aligned.apk"
"$JAVA_HOME/bin/keytool" -genkeypair -keystore "$work/ks" -storepass android -keypass android \
  -alias demo -keyalg RSA -validity 30 -dname CN=demo >/dev/null 2>&1
"$tools/apksigner" sign --ks "$work/ks" --ks-pass pass:android --out "$out" "$work/aligned.apk"
echo "$out"
