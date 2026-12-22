#!/usr/bin/env bash
# Builds the R3 Code Android APK for sideloading. Run it on Linux with JDK 17, ANDROID_HOME and the
# workspace dependencies, in a checkout you can throw away: it rebrands the tree.
#   scripts/r3-android-apk.sh <output.apk>
# Sign with R3_ANDROID_KEYSTORE and R3_ANDROID_KEYSTORE_PASSWORD (alias "r3code"). Android only
# installs an update signed with the same key. Without them the APK gets Expo's public debug key.
set -euo pipefail

: "${ANDROID_HOME:?points at the Android SDK}"
out="$(realpath -m "${1:?output path}")"
cd "$(dirname "$0")/.."

node scripts/r3-rebrand.ts

export EXPO_NO_GIT_STATUS=1 MOBILE_VERSION_POLICY=appVersion NODE_ENV=production
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=4096}"
cd apps/mobile
pnpm exec expo prebuild --clean --platform android --no-install
cd android

./gradlew :app:assembleRelease --no-daemon \
  "-PreactNativeArchitectures=${R3_ANDROID_ABIS:-arm64-v8a}"

apk=app/build/outputs/apk/release/app-release.apk
mkdir -p "$(dirname "$out")"
if [[ -n "${R3_ANDROID_KEYSTORE:-}" ]]; then
  # Expo's release build is debug-signed; this replaces that signature.
  : "${R3_ANDROID_KEYSTORE_PASSWORD:?}"
  export R3_ANDROID_KEYSTORE_PASSWORD
  apksigner="$(printf '%s\n' "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -1)"
  "$apksigner" sign --ks "$R3_ANDROID_KEYSTORE" --ks-key-alias r3code \
    --ks-pass env:R3_ANDROID_KEYSTORE_PASSWORD --out "$out" "$apk"
  rm -f "$out.idsig"
else
  cp "$apk" "$out"
fi
echo "wrote $out"
