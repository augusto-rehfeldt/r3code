#!/usr/bin/env bash
# Builds the R3 Code Android APK for sideloading. Run it on Linux with JDK 17, ANDROID_HOME and the
# workspace dependencies, in a checkout you can throw away: it rebrands the tree.
#   scripts/r3-android-apk.sh <output.apk>
#   scripts/r3-android-apk.sh --update <feed dir>
# The second form publishes the JavaScript as an over-the-air update for installed APKs. Both need
# R3_MOBILE_UPDATE_URL and R3_MOBILE_UPDATE_CERTIFICATE (a PEM path) for that; publishing also needs
# R3_MOBILE_UPDATE_KEY. See scripts/r3-android-update.mjs for the feed.
# Increment R3_ANDROID_VERSION_CODE for each native build. Keep it unchanged for OTA releases.
# Publish R3-Code.apk first, then R3-Code.version beside it on the private update feed.
# Sign with R3_ANDROID_KEYSTORE and R3_ANDROID_KEYSTORE_PASSWORD (alias "r3code"). Android only
# installs an update signed with the same key. Without them the APK gets Expo's public debug key.
set -euo pipefail

: "${ANDROID_HOME:?points at the Android SDK}"
update=
if [[ "${1:-}" == --update ]]; then update=1; shift; fi
out="$(realpath -m "${1:?output path}")"
cd "$(dirname "$0")/.."

# Upstream's public client settings. r3-rebrand.ts makes the app ignore them, but they are part of
# the runtime version, so installed APKs only take updates built with them.
[[ -f .env ]] || cp .env.example .env
if [[ -n "${R3_MOBILE_UPDATE_URL:-}" ]]; then
  cp "${R3_MOBILE_UPDATE_CERTIFICATE:?}" apps/mobile/r3-updates.pem
  export R3_MOBILE_UPDATE_CERTIFICATE=./r3-updates.pem
fi
node scripts/r3-rebrand.ts

export EXPO_NO_GIT_STATUS=1 MOBILE_VERSION_POLICY=fingerprint NODE_ENV=production
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=4096}"
if [[ -n "$update" ]]; then exec node scripts/r3-android-update.mjs "$out"; fi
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
if [[ -n "${R3_ANDROID_KEYSTORE:-}" && -n "${R3_MOBILE_UPDATE_URL:-}" ]]; then
  version="$("${apksigner%/*}/aapt" dump badging "$out" | sed -n "1s/.*versionCode='\([0-9]*\)'.*/\1/p")"
  [[ "$version" == "${R3_ANDROID_VERSION_CODE:-2}" ]] || exit 1
  printf '%s\n' "$version" > "${out%.apk}.version"
fi
echo "wrote $out"
