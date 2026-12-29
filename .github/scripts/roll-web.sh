#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}" "${GITHUB_REPOSITORY:?}" "${GITHUB_RUN_ID:?}" "${GITHUB_RUN_ATTEMPT:?}"
: "${CLOUDFLARE_ACCOUNT_ID:?}" "${CLOUDFLARE_API_TOKEN:?}" "${LEARN_ORIGIN_TOKEN:?}"
umask 077
root="$RUNNER_TEMP/learn-web-build"
baseline="$root/baseline"
candidate="$root/candidate"
active=$(< "$root/active")
[[ "$active" =~ ^[a-f0-9]{40}$ && "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ ]]
worker=taskly-learn
asset=learn-web-build.tar.gz
assets=output/v1/workers/default/assets
cf="$PWD/node_modules/.bin/cf"
scripts="$PWD/../.github/scripts"
secrets=$(mktemp "$RUNNER_TEMP/learn-secrets-XXXXXX.json")
jq -n 'env | {LEARN_ORIGIN_TOKEN}' > "$secrets"
unset LEARN_ORIGIN_TOKEN
rollback=''
cleanup() {
  local status=$?
  trap - EXIT
  # A superseded rollout exits zero, but still needs to restore the old version.
  # Only a fully verified rollout clears rollback.
  if [[ -n "$rollback" ]]; then
    echo 'Rolling traffic back to the previous web export.' >&2
    if ! deploy_versions "$rollback"; then
      echo 'Worker rollback failed. Check the active deployment.' >&2
      status=1
    fi
  fi
  rm -f "$secrets"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# shellcheck source=.github/scripts/check-main.sh
source "$scripts/check-main.sh"

download_build() {
  local sha=$1 destination=$2
  gh release download "learn-$sha" -R "$GITHUB_REPOSITORY" -p "$asset" -O - |
    tar -xzf - -C "$destination" --no-same-owner --no-same-permissions
  [[ -f "$destination/$assets/login.html" && -f "$destination/web-history" ]]
}

deploy_versions() {
  local baseline_id=$1 candidate_id=${2:-} percentage=${3:-0}
  local versions
  versions=$(jq -cn --arg baseline "$baseline_id" --arg next "$candidate_id" --argjson share "$percentage" '
    [{version_id:$baseline, percentage:(100 - $share)}] +
    (if $next == "" then [] else [{version_id:$next, percentage:$share}] end)')
  "$cf" workers deployments create --worker "$worker" --strategy percentage --versions "$versions" >/dev/null
}

upload_version() {
  local location=$1 tag="${2:0:12}-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$3"
  mkdir -p .cloudflare
  # The CLI validates the prebuilt bundle in the project directory.
  cp -a "$location/output" .cloudflare/output || return 1
  "$cf" workers versions create --prebuilt --dry-run >&2 &&
    "$cf" workers versions create --prebuilt --tag "$tag" --secrets-file "$secrets" >&2 || return 1
  rm -r .cloudflare/output || return 1
  local id
  for ((attempt=0; attempt<6; attempt++)); do
    if id=$("$cf" workers versions get latest --worker "$worker" |
      jq -er --arg tag "$tag" '(.result // .) |
        select(.annotations["workers/tag"] == $tag) | .id | select(test("^[0-9a-f-]{36}$"))'); then
      printf '%s\n' "$id"
      return 0
    fi
    sleep 2
  done
  echo "Could not resolve the uploaded Worker version for $tag." >&2
  return 1
}

verify() {
  LEARN_WEB_ASSETS="$1/$assets" LEARN_WEB_EXPECTED_REVISION="$2" LEARN_WEB_OVERRIDE="${3:-}" \
    LEARN_WEB_COMPAT_ASSETS="${4:-}" bash "$scripts/check-web.sh"
}

deploy_triggers() {
  local status=0
  mkdir -p .cloudflare
  cp -a "$1/output" .cloudflare/output
  "$cf" workers triggers deploy --prebuilt || status=$?
  rm -r .cloudflare/output
  return "$status"
}

current_main
# A single /login response can come from either version after an interrupted rollout.
# Keep the zero-percent compatibility version, but require a single traffic owner.
if ! live=$("$cf" workers deployments list --worker "$worker" |
  jq -er '(.result // .) | .deployments[0].versions |
    select(type == "array" and all(.[]; .percentage == 100 or .percentage == 0)) |
    map(select(.percentage == 100)) | select(length == 1) |
    .[0].version_id | select(test("^[0-9a-f-]{36}$"))'); then
  echo 'Cannot confirm one Worker at 100%. Check Cloudflare Deployments and restore the previous compatible version to 100% if traffic is split.' >&2
  exit 1
fi
if [[ "$active" == "$GITHUB_SHA" ]]; then
  download_build "$active" "$baseline"
  verify "$baseline" "$active"
  # The previous run may have stopped after reaching 100% but before this step.
  current_main
  deploy_triggers "$baseline"
  exit
fi
if [[ ! -f "$baseline/$assets/login.html" ]]; then
  download_build "$active" "$baseline"
fi

# Archive the exact production build before it can serve traffic. Retries reuse it.
release=$(gh api "repos/$GITHUB_REPOSITORY/releases/tags/learn-$GITHUB_SHA")
if jq -e --arg asset "$asset" 'any(.assets[]; .name == $asset)' <<< "$release" >/dev/null; then
  mv "$candidate" "$root/rebuild"
  mkdir "$candidate"
  download_build "$GITHUB_SHA" "$candidate"
  cp -a "$candidate/$assets/__learn" "$baseline/$assets/"
else
  python3 "$scripts/pack-web.py" "$baseline" "$candidate" "$GITHUB_SHA"
  tar -C "$candidate" -czf "$root/$asset" output web-history
  gh release upload "learn-$GITHUB_SHA" "$root/$asset" -R "$GITHUB_REPOSITORY"
fi

bridge=$(upload_version "$baseline" "$active" bridge)
next=$(upload_version "$candidate" "$GITHUB_SHA" candidate)
current_main

# First distribute assets for both versions, while serving the existing web export.
rollback=$live
deploy_versions "$bridge" "$next" 0
verify "$baseline" "$active"
verify "$candidate" "$GITHUB_SHA" "$next" "$baseline/$assets"
verify "$baseline" "$active" "$bridge" "$candidate/$assets"
# Once users have seen the candidate HTML, rollback needs the shared assets too.
rollback=$bridge
sleep 15
for share in 10 50 100; do
  current_main
  deploy_versions "$bridge" "$next" "$share"
  sleep 15
  verify "$candidate" "$GITHUB_SHA" "$next" "$baseline/$assets"
  verify "$baseline" "$active" "$bridge" "$candidate/$assets"
done
verify "$candidate" "$GITHUB_SHA"
deploy_triggers "$candidate"
rollback=''
