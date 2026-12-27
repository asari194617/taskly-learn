#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}" "${RUNNER_TEMP:?}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
tag="learn-$GITHUB_SHA"
archive=learn-linux-amd64.tar.gz
stage=$(mktemp -d "$RUNNER_TEMP/learn-release-XXXXXX")
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -mod=readonly -trimpath \
  -buildvcs=false -o "$stage/learn" ./cmd/learn
test -s migrations/atlas.sum
mkdir "$stage/migrations"
cp migrations/*.sql migrations/atlas.sum "$stage/migrations/"
cd "$stage"
# Re-running the same commit must not replace an existing production release.
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
  -czf "$archive" learn migrations
sha256sum "$archive" > "$archive.sha256"
repo="repos/$GITHUB_REPOSITORY"
if [[ "$(gh api "$repo/commits/main" --jq .sha)" != "$GITHUB_SHA" ]]; then
  echo 'A newer commit has reached main. Refusing a stale deployment.' >&2
  exit 1
fi
if gh release view "$tag" -R "$GITHUB_REPOSITORY" >/dev/null 2>&1; then
  digest="sha256:$(cut -d' ' -f1 "$archive.sha256")"
  gh api "$repo/releases/tags/$tag" | jq -e \
    --arg sha "$GITHUB_SHA" --arg asset "$archive" --arg digest "$digest" '
    .author.login == "github-actions[bot]" and .target_commitish == $sha
    and .draft == false and .prerelease == false
    and any(.assets[]; .name == $asset and .digest == $digest)' >/dev/null
else
  gh release create "$tag" "$archive" "$archive.sha256" -R "$GITHUB_REPOSITORY" \
    --target "$GITHUB_SHA" --title "Learn ${GITHUB_SHA:0:12}" --latest=false \
    --notes "Linux amd64 API and Atlas migrations for $GITHUB_SHA."
fi
[[ "$(gh api "$repo/git/ref/tags/$tag" --jq '.object.sha')" == "$GITHUB_SHA" ]]
