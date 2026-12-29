#!/usr/bin/env bash
# Run the report job's inline step with only jq and a mock curl on PATH.
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
awk '
  /^      - name: / { alert = /Alert Discord on production failures/; body = 0 }
  alert && /^        run: \|/ { body = 1; next }
  body { sub(/^          /, ""); print }
' .github/workflows/deploy.yml > "$tmp/step"
ln -s "$(command -v jq)" "$tmp/jq"
cat > "$tmp/curl" <<'MOCK'
#!/bin/bash
set -eu
printf '%s\n' "$@" > "$TMP_CASE/args"
[[ -z ${DISCORD_WEBHOOK_URL+x} ]]
IFS= read -r config
[[ $config == 'url = "https://discord.com/api/webhooks/123/mock-private"' ]]
while (( $# )); do
  if [[ $1 == --data-binary ]]; then printf '%s' "$2" > "$TMP_CASE/body"; fi
  shift
done
echo "$config" >&2
printf '%s' "$MOCK_STATUS"
exit "$MOCK_EXIT"
MOCK
chmod +x "$tmp/curl"
export TMP_CASE="$tmp" GITHUB_SHA=0123456789abcdef0123456789abcdef01234567
export RUN_URL=https://example.invalid/run API_STATUS=failure WEB_STATUS=skipped
webhook=https://discord.com/api/webhooks/123/mock-private

check() {
  local result=0
  rm -f "$tmp/args" "$tmp/body"
  PATH="$tmp" DISCORD_WEBHOOK_URL="$1" MOCK_STATUS="$2" MOCK_EXIT="$3" \
    /bin/bash -x "$tmp/step" > "$tmp/log" 2>&1 || result=$?
  [[ $result == "$4" ]]
  if grep -q 'mock-private' "$tmp/log"; then exit 1; fi
  if [[ $1 != "$webhook" ]]; then
    [[ ! -e "$tmp/args" ]]
    return
  fi
  if grep -q 'mock-private' "$tmp/args"; then exit 1; fi
  args=$(paste -sd ' ' "$tmp/args")
  [[ $args == *'--config - '* && $args == *'--max-time 15 --retry 2 '* && $args == *'--output /dev/null '* ]]
  jq -e '
    .allowed_mentions.parse == [] and (.embeds | length == 1) and
    (.embeds[0] | .url == env.RUN_URL and .description == "main • 0123456789ab" and
      .title == "Taskly Learn 本番デプロイを確認してください" and .color == 14764073 and
      .fields == [{name:"API / Atlas",value:env.API_STATUS,inline:true},{name:"Workers",value:env.WEB_STATUS,inline:true}])
  ' "$tmp/body" >/dev/null
}

check "$webhook" 204 0 0
API_STATUS=success WEB_STATUS=failure check "$webhook" 204 0 0
check "$webhook" 302 0 1
check "$webhook" 503 22 1
check "$webhook" 000 28 1
check "" 204 0 1
check "$webhook/github" 204 0 1
check "$webhook"$'\n' 204 0 1
