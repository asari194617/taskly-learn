#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}" "${GITHUB_REPOSITORY:?}"
root="$RUNNER_TEMP/learn-web-build"
mkdir -p "$root/candidate" "$root/baseline"
export LEARN_WEB_REVISION="$GITHUB_SHA"
npm run build
./node_modules/.bin/vite build --config worker/vite.config.ts
mv .cloudflare/output "$root/candidate/"

# After the first rollout, the default-serving Worker identifies its archived build.
# Rebuild the previously deployed export once to seed the unversioned clients.
active=$(curl --disable -fsS --max-time 15 -o /dev/null \
  -w '%header{x-learn-web-revision}' https://learn.taskly.iy0306.com/login)
if [[ -n "$active" ]]; then
  [[ "$active" =~ ^[a-f0-9]{40}$ ]]
else
  active=$(gh run list -R "$GITHUB_REPOSITORY" --workflow deploy.yml --branch main \
    --status success --limit 1 --json headSha --jq '.[0].headSha')
  [[ "$active" =~ ^[a-f0-9]{40}$ && "$active" != "$GITHUB_SHA" ]]
  git fetch --no-tags origin "$active"
  mkdir "$root/legacy"
  git -C .. archive "$active" web | tar -xf - -C "$root/legacy"
  (
    cd "$root/legacy/web"
    unset LEARN_WEB_REVISION GH_TOKEN
    npm ci
    npm run build
  )
  mv out "$root/current-export"
  mv "$root/legacy/web/out" out
  LEARN_WEB_REVISION="$active" ./node_modules/.bin/vite build --config worker/vite.config.ts
  mv .cloudflare/output "$root/baseline/"
  mv out "$root/legacy-export"
  mv "$root/current-export" out
fi
printf '%s\n' "$active" > "$root/active"
