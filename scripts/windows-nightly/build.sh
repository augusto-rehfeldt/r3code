#!/usr/bin/env bash
set -euo pipefail
if [[ ${R3_MEMORY_SCOPE:-0} != 1 ]];then
 exec systemd-run --scope -p MemoryHigh=3100M -p MemoryMax=3650M -p MemorySwapMax=512M env R3_MEMORY_SCOPE=1 bash build.sh "$1"
fi
exec >> "$PWD/$1.steps.log" 2>&1
base=$PWD
channel=$1
export CI=true T3CODE_WEB_SOURCEMAP=0 T3CODE_DESKTOP_UPDATE_REPOSITORY=augusto-rehfeldt/r3code T3CODE_DESKTOP_REUSE_RESOURCE_MONITOR=true GOMAXPROCS=1 GOMEMLIMIT=1700MiB RAYON_NUM_THREADS=1 CARGO_BUILD_JOBS=1 UV_THREADPOOL_SIZE=2 VITEST_MAX_WORKERS=1 MALLOC_ARENA_MAX=2 NODE_OPTIONS=--max-old-space-size=2550
[[ $channel =~ ^[0-9]+\.[0-9]+\.[0-9]+-nightly\.[0-9]{8}\.[0-9]+$ ]]
export PATH=/opt/node/bin:$PATH
V=$channel; brand=nightly; manifest=nightly; prior=$HOME/int29
root=$HOME/picker-$V
state=$HOME/.picker-$V
mkdir -p "$root" "$state"
step(){ local key=$1;shift; if [[ ! -f "$state/$key" ]];then echo "$(date) STEP $key"; "$@";touch "$state/$key";fi; }
cd "$root"
step source tar -xf "$base/$channel.tar"
step init git init -q
step stage git add -A
step commit git -c core.hooksPath=/dev/null -c user.email=build@localhost -c user.name=build commit -qm source
node --version

step deps pnpm install --frozen-lockfile --prefer-offline
export PATH="$root/node_modules/.bin:$PATH"
echo "5735285e74e6394ac89591f05c79033f5952302b24d3a818c55ab56f37129bde  $base/zip-linux" | sha256sum -c -
install -m755 "$base/zip-linux" "$root/node_modules/.bin/zip"
step test vp test run apps/desktop/src/updates/launchOffer.test.ts apps/desktop/src/updates/DesktopUpdates.test.ts apps/web/src/components/chat/EffortGlyph.test.ts apps/web/src/components/chat/piModelLabel.test.ts
if [[ ! -e "$state/brand" ]];then
 git restore --worktree .
fi
step brand node scripts/r3-rebrand.ts
step version node scripts/update-release-package-versions.ts "$V"
step monitors cp -r "$prior/native/resource-monitor/target" native/resource-monitor/
mkdir -p "$state/cli-monitors"/{win32-x64,linux-x64}
cp native/resource-monitor/target/x86_64-pc-windows-msvc/release/t3-resource-monitor.exe "$state/cli-monitors/win32-x64/"
cp native/resource-monitor/target/x86_64-unknown-linux-gnu/release/t3-resource-monitor "$state/cli-monitors/linux-x64/"
(cd apps/web && APP_VERSION="$V" step web vp build)
test -s apps/web/dist/index.html
grep -qlF "$V" apps/web/dist/assets/ownerWindow-*.js
(cd apps/server && APP_VERSION="$V" step server node scripts/cli.ts build)
test -s apps/server/dist/client/index.html
(cd apps/desktop && step annotation node scripts/build-preview-annotation-css.mjs && step desktop vp pack)
step assets node scripts/apply-web-brand-assets.ts "$brand" apps/server/dist/client
nv="$(node -p 'require("./package.json").engines.node')"
if [[ ! -e apps/server/.node-version ]];then echo "$nv" > apps/server/.node-version;fi
step linux node apps/server/scripts/cli.ts build-exe --verbose
step tar node scripts/build-cli-archive.ts --platform linux --arch x64 --version "$V" --resource-monitor-dir "$state/cli-monitors" --output-dir release-cli
step smoke node scripts/smoke-cli-archive.ts --archive "release-cli/t3-$V-linux-x64.tar.gz" --expect-version "$V"
name="node-v$nv-win-x64"
cache=$HOME/.cache/tsdown/node/v$nv/win-x64
mkdir -p "$cache"
if [[ ! -e "$state/download" ]];then
 dl=$state
 (cd "$dl";for f in "$name.zip" SHASUMS256.txt;do if [[ ! -f $f ]];then curl -fsSL --retry 3 -o "$f.part" "https://nodejs.org/dist/v$nv/$f";mv "$f.part" "$f";fi;done;grep " $name.zip$" SHASUMS256.txt|sha256sum -c -;unzip -p "$name.zip" "$name/node.exe" > "$state/node.exe";if [[ -f "$cache/node.exe" ]];then cmp "$state/node.exe" "$cache/node.exe";else cp "$state/node.exe" "$cache/node.exe";fi)
 touch "$state/download"
fi
step win node apps/server/scripts/cli.ts build-exe --verbose --target win-x64
step zip node scripts/build-cli-archive.ts --platform win --arch x64 --version "$V" --resource-monitor-dir "$state/cli-monitors" --output-dir release-cli
(cd release-cli && sha256sum t3-*.tar.gz t3-*.zip > SHA256SUMS && sha256sum -c SHA256SUMS)
step nsis vp run dist:desktop:artifact --platform win --target nsis --arch x64 --build-version "$V" --skip-build --verbose --wsl-runtime "release-cli/t3-$V-linux-x64.tar.gz"
out=/mnt/e/wsl-build-logs/out-$V
mkdir -p "$out"
cp release/*.exe release/*.blockmap release/$manifest.yml release-cli/* "$out/"
(cd "$out" && sha256sum -c SHA256SUMS)
echo BUILD_OK
