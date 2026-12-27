#!/usr/bin/env bash
# Runs only as a DynamicUser. No Docker access and no deployment credentials.
set -euo pipefail
umask 077
cd "${RUNTIME_DIRECTORY:?}"
repo=https://github.com/asari194617/taskly-learn
api=https://api.github.com/repos/asari194617/taskly-learn
asset=learn-linux-amd64.tar.gz
get() {
  curl --proto '=https' -fsSL --connect-timeout 8 --max-time 80 \
    --max-filesize 33554432 "$@"
}
head_sha() {
  git ls-remote --exit-code "$repo.git" refs/heads/main | cut -f1
}
sha=$(head_sha)
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
if [[ -e /srv/taskly-learn/needs-recovery ]]; then
  echo 'A deployment needs operator review.' >&2
  exit 1
fi
if [[ -e /srv/taskly-learn/current && "$(< /srv/taskly-learn/current)" == "$sha" ]]; then
  exit 0
fi
tag="learn-$sha"
# A new main commit may not have finished building its release yet.
if ! get "$api/releases/tags/$tag" -o release.json; then
  echo "Waiting for release $sha" >&2
  exit 1
fi
digest=$(jq -er --arg sha "$sha" --arg tag "$tag" --arg asset "$asset" '
  select(.author.login == "github-actions[bot]" and .draft == false and
         .prerelease == false and .target_commitish == $sha and .tag_name == $tag)
  | .assets[] | select(.name == $asset and .state == "uploaded" and
                       .uploader.login == "github-actions[bot]") | .digest' release.json)
[[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]
[[ "$(git ls-remote --exit-code "$repo.git" "refs/tags/$tag" | cut -f1)" == "$sha" ]]
get "$repo/releases/download/$tag/$asset" -o archive
printf '%s  archive\n' "${digest#sha256:}" | sha256sum --check --status
# Extract only regular files from the two permitted paths in a private directory.
stage=$(mktemp -d incoming.XXXXXXXX)
tar -xzf archive -C "$stage" --no-same-owner --no-same-permissions -- learn migrations
[[ "$(head_sha)" == "$sha" ]]
mv -T "$stage" "ready-$sha"
printf '%s\n' "$sha" > candidate
