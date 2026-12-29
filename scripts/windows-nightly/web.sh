#!/usr/bin/env bash
# Reuse dependencies and the branded modules of the *installed* verified release only.
set -euo pipefail
v=$1
id=$2
[[ $v =~ ^[0-9]+\.[0-9]+\.[0-9]+-nightly\.[0-9]{8}\.[0-9]+$ && $id =~ ^[a-f0-9]{40}$ ]]
if [[ ${R3_WEB_SCOPE:-0} != 1 ]]; then
  exec systemd-run --scope -p MemoryHigh=2450M -p MemoryMax=3650M -p MemorySwapMax=512M env R3_WEB_SCOPE=1 bash web.sh "$v" "$id"
fi
export CI=true T3CODE_WEB_SOURCEMAP=0 PATH=/opt/node/bin:$PATH GOMAXPROCS=1 GOMEMLIMIT=1700MiB RAYON_NUM_THREADS=1 VITEST_MAX_WORKERS=1 NODE_OPTIONS=--max-old-space-size=2550
host=$PWD
base=$HOME/picker-$v
[[ -f $HOME/.picker-$v/nsis && -x $base/node_modules/.bin/vp ]]
root=$(mktemp -d "$HOME/r3-web-XXXXXXXX")
trap 'rm -rf -- "$root"' EXIT
cd "$root"
tar -xf "$host/$id.web.tar"
# Do not follow links from the input into the warm release when branding.
if find apps/web -type l -print -quit | grep -q .; then exit 1; fi
git init -q
git add -f apps/web/src apps/web/index.html apps/web/public
node scripts/r3-rebrand.ts --renderer-only
cp -a "$base/apps/web/src/i18n/translations/." apps/web/src/i18n/translations/
cp "$base/apps/web/package.json" apps/web/package.json
for item in "$base"/*; do
  case ${item##*/} in apps|branding|scripts|release|release-cli) continue ;; esac
  ln -s "$item" .
done
for item in "$base"/apps/*; do
  [[ ${item##*/} == web ]] || ln -s "$item" apps/
done
ln -s "$base/scripts/lib" scripts/lib
ln -s "$base/apps/web/node_modules" apps/web/node_modules
export PATH="$root/node_modules/.bin:$PATH"
(cd apps/web && vp test run src/components/chat/EffortGlyph.test.ts src/components/chat/piModelLabel.test.ts)
(cd apps/web && APP_VERSION="$v" vp build)
test -s apps/web/dist/index.html
node "$base/scripts/apply-web-brand-assets.ts" nightly "$root/apps/web/dist"
mkdir "$host/$id.web.tmp"
cp -r apps/web/dist/. "$host/$id.web.tmp/"
mv "$host/$id.web.tmp" "$host/$id.web"
