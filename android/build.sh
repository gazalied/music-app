#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
: "${SDK:?Set ANDROID_HOME to Android SDK}"
PLATFORM="$SDK/platforms/android-35/android.jar"
TOOLS="$SDK/build-tools/35.0.0"
OUT="$PWD/android/build"
test -f "$PLATFORM";test -x "$TOOLS/aapt2"
mkdir -p "$OUT"/{assets,classes,dex,res/drawable-nodpi}
cp index.html style.css icon.svg icon-192.png icon-512.png "$OUT/assets/"
cp -R fonts "$OUT/assets/"
cp android/native-player.mjs "$OUT/assets/app.mjs"
# Native rendering uses the same markup, without a PWA manifest or service worker.
sed -i 's|<link rel="manifest" href="./manifest.webmanifest">||' "$OUT/assets/index.html"
cp icon-192.png "$OUT/res/drawable-nodpi/ic_launcher.png"
"$TOOLS/aapt2" compile --dir "$OUT/res" -o "$OUT/resources.zip"
"$TOOLS/aapt2" link -I "$PLATFORM" --manifest android/src/main/AndroidManifest.xml -A "$OUT/assets" -R "$OUT/resources.zip" -o "$OUT/resources.apk" --auto-add-overlay
javac -encoding UTF-8 -source 8 -target 8 -classpath "$PLATFORM" -d "$OUT/classes" android/src/main/java/id/gazalied/music/MainActivity.java
"$TOOLS/d8" --min-api 23 --lib "$PLATFORM" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
cp "$OUT/resources.apk" "$OUT/unaligned.apk"
(cd "$OUT/dex"; zip -q -j "$OUT/unaligned.apk" classes*.dex)
"$TOOLS/zipalign" -f -p 4 "$OUT/unaligned.apk" "$OUT/music-unsigned.apk"
# Never commit the keystore or its password. A test key generated here is suitable only for development.
if [[ -n "${MUSIC_KEYSTORE:-}" ]]; then
  : "${MUSIC_KEY_PASSWORD:?Set signing password}"
  "$TOOLS/apksigner" sign --ks "$MUSIC_KEYSTORE" --ks-key-alias music --ks-pass env:MUSIC_KEY_PASSWORD --out "$OUT/music.apk" "$OUT/music-unsigned.apk"
else
  keytool -genkeypair -keystore "$OUT/test.keystore" -alias music -keyalg RSA -keysize 2048 -validity 10000 -storepass android -keypass android -dname "CN=Music Android development build" -noprompt
  "$TOOLS/apksigner" sign --ks "$OUT/test.keystore" --ks-key-alias music --ks-pass pass:android --out "$OUT/music.apk" "$OUT/music-unsigned.apk"
fi
"$TOOLS/apksigner" verify --verbose "$OUT/music.apk"
"$TOOLS/aapt2" dump badging "$OUT/music.apk" 
