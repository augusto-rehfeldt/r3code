#!/usr/bin/env bash
# R3 Code release helper, used by .github/workflows/r3-release.yml and runnable locally.
#
#   r3-release.sh plan <nightly|stable> <run-number> [force]
#       Resolves the upstream base and the heads of the branches in .github/r3-branches.txt,
#       and prints GitHub-output lines: build, base, branches, fingerprint, version, tag.
#       build=false when a release with the same inputs already exists (unless force=true).
#   r3-release.sh assemble <base-sha> "<branch>=<sha> ..."
#       Checks out the base and merges each branch head onto it. Exits non-zero on a conflict.
#
# Env: UPSTREAM (default pingdotgg/t3code), FORK (default $GITHUB_REPOSITORY).
set -euo pipefail

UPSTREAM="${UPSTREAM:-pingdotgg/t3code}"
FORK="${FORK:-${GITHUB_REPOSITORY:-augusto-rehfeldt/r3code}}"
UPSTREAM_URL="https://github.com/${UPSTREAM}.git"
FORK_URL="https://github.com/${FORK}.git"
BRANCH_LIST="$(dirname "$0")/../r3-branches.txt"

die() { echo "r3-release: $*" >&2; exit 1; }

plan() {
  local channel="$1" run="$2" force="${3:-false}"
  local base base_label version
  case "$channel" in
    nightly)
      # Newest upstream nightly tag by date, then run number. Annotated tags list a peeled ^{} line.
      local refs tag
      refs="$(git ls-remote --tags "$UPSTREAM_URL" 'refs/tags/v*-nightly.*')"
      tag="$(sed -nE 's#^[0-9a-f]+\s+refs/tags/(v[^^]+-nightly\.([0-9]{8})\.([0-9]+))$#\2 \3 \1#p' <<<"$refs" |
        sort -k1,1n -k2,2n | tail -1 | cut -d' ' -f3)"
      [[ -n "$tag" ]] || die "no upstream nightly tag found"
      base="$(awk -v t="refs/tags/${tag}^{}" '$2==t{print $1}' <<<"$refs")"
      [[ -n "$base" ]] || base="$(awk -v t="refs/tags/${tag}" '$2==t{print $1}' <<<"$refs")"
      base_label="$UPSTREAM@$tag"
      local core="${tag#v}"
      core="${core%%-nightly.*}"
      # Upstream-style nightly version, so the app treats it as the nightly channel.
      version="${core}-nightly.$(date -u +%Y%m%d).${run}"
      ;;
    stable)
      base="$(git ls-remote "$UPSTREAM_URL" refs/heads/main | cut -f1)"
      [[ -n "$base" ]] || die "cannot resolve ${UPSTREAM} main"
      base_label="$UPSTREAM@main"
      local pkg major minor patch
      pkg="$(curl -fsSL "https://raw.githubusercontent.com/${UPSTREAM}/${base}/apps/desktop/package.json")"
      IFS=. read -r major minor patch < <(sed -nE 's/^\s*"version": "([0-9]+\.[0-9]+\.[0-9]+)".*/\1/p' <<<"$pkg")
      [[ -n "$patch" ]] || die "cannot read the desktop version at ${base}"
      (( run < 10000 )) || die "run number ${run} no longer fits the stable version scheme"
      # Plain semver (a prerelease tag would change electron-builder's channel file). Patch*10000+run
      # keeps every build above the last one and above every build of an older upstream version.
      version="${major}.${minor}.$(( patch * 10000 + run ))"
      ;;
    *) die "unknown channel '$channel'" ;;
  esac

  local branches="" line sha
  while IFS= read -r line; do
    line="${line%%#*}"
    line="$(echo "$line" | xargs)"
    [[ -n "$line" ]] || continue
    case "$line" in
      "$channel":*) line="${line#*:}" ;;
      nightly:*|stable:*) continue ;;
    esac
    sha="$(git ls-remote "$FORK_URL" "refs/heads/${line}" | cut -f1)"
    [[ -n "$sha" ]] || die "branch '${line}' is listed in r3-branches.txt but not on ${FORK}"
    branches+="${line}=${sha} "
  done <"$BRANCH_LIST"
  branches="${branches% }"

  local fingerprint
  fingerprint="$(printf '%s\n%s\n%s\n' "$channel" "$base" "$branches" | sha256sum | cut -c1-16)"

  local build=true
  if [[ "$force" != "true" ]] &&
    gh api "repos/${FORK}/releases?per_page=100" --jq '.[].body' 2>/dev/null |
    grep -q "r3-fingerprint: ${fingerprint}"; then
    build=false
  fi

  echo "build=${build}"
  echo "base=${base}"
  echo "base_label=${base_label}"
  echo "branches=${branches}"
  echo "fingerprint=${fingerprint}"
  echo "version=${version}"
  echo "tag=v${version}"
}

assemble() {
  local base="$1" branches="$2" entry name sha
  git config user.name "r3-release"
  git config user.email "r3-release@users.noreply.github.com"
  git remote get-url upstream >/dev/null 2>&1 || git remote add upstream "$UPSTREAM_URL"
  git fetch --no-tags --filter=blob:none upstream "$base"
  git checkout --force -B r3-build "$base"
  for entry in $branches; do
    name="${entry%%=*}"
    sha="${entry#*=}"
    git fetch --no-tags --filter=blob:none origin "$sha"
    echo "::group::merge ${name} (${sha:0:10})"
    if ! git merge --no-ff --no-edit -m "r3: merge ${name}" "$sha"; then
      git diff --name-only --diff-filter=U | sed 's/^/conflict: /'
      git merge --abort || true
      echo "::endgroup::"
      die "'${name}' does not merge cleanly onto ${base:0:10}. Rebase it onto upstream main and push it."
    fi
    echo "::endgroup::"
  done
  git log --oneline -1
}

case "${1:-}" in
  plan) shift; plan "$@" ;;
  assemble) shift; assemble "$@" ;;
  *) die "usage: r3-release.sh plan <nightly|stable> <run-number> [force] | assemble <base> '<branch>=<sha> ...'" ;;
esac
