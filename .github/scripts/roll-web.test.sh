#!/usr/bin/env bash
# Run roll-web.sh against a disposable project. No tokens, network or Worker needed.
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/web/node_modules/.bin" "$scratch/.github/scripts"
cp "$scripts/pack-web.py" "$scratch/.github/scripts/"
cd "$scratch/web"
export PATH="$PWD/node_modules/.bin:$PATH"
export GITHUB_REPOSITORY=example/test GITHUB_RUN_ID=1 GITHUB_RUN_ATTEMPT=2
export GITHUB_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export CLOUDFLARE_ACCOUNT_ID=test CLOUDFLARE_API_TOKEN=test LEARN_ORIGIN_TOKEN=test
old=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
assets=output/v1/workers/default/assets

cat > node_modules/.bin/gh <<'END'
#!/usr/bin/env bash
set -eu
case "$1 $2" in
  'api repos/example/test/commits/main') echo "$GITHUB_SHA" ;;
  'api repos/example/test/releases/tags/'*) echo '{"assets":[]}' ;;
  'release download')
    echo download >> "$RUNNER_TEMP/events"
    tar -C "$RUNNER_TEMP/archive" -czf - output web-history ;;
  'release upload') echo upload >> "$RUNNER_TEMP/events" ;;
  *) exit 1 ;;
esac
END
cat > node_modules/.bin/cf <<'END'
#!/usr/bin/env bash
set -eu
log="$RUNNER_TEMP/events"
case "$1 $2 $3" in
  'workers deployments list') echo list >> "$log"; echo "$DEPLOYMENTS" ;;
  'workers deployments create') jq -r '.[1].percentage' <<< "$9" >> "$log" ;;
  'workers versions create')
    if [[ "$5" == --tag ]]; then
      echo "$6" > "$RUNNER_TEMP/tag"
      echo version >> "$log"
    fi ;;
  'workers versions get')
    tag=$(< "$RUNNER_TEMP/tag")
    id=11111111-1111-1111-1111-111111111111
    if [[ "$tag" == *-candidate ]]; then id=22222222-2222-2222-2222-222222222222; fi
    jq -n --arg tag "$tag" --arg id "$id" '{id:$id,annotations:{"workers/tag":$tag}}' ;;
  'workers triggers deploy')
    echo "triggers $(< .cloudflare/output/source)" >> "$log"
    [[ "$4" == --prebuilt && ! -f "$RUNNER_TEMP/fail-triggers" ]] ;;
  *) exit 1 ;;
esac
END
printf '#!/usr/bin/env bash\nexit 0\n' > node_modules/.bin/sleep
chmod +x node_modules/.bin/*
cat > ../.github/scripts/check-web.sh <<'END'
set -eu
[[ "$(< "$LEARN_WEB_ASSETS/login.html")" == "$LEARN_WEB_EXPECTED_REVISION" ]]
echo verify >> "$RUNNER_TEMP/events"
END

setup() {
  export RUNNER_TEMP="$scratch/$1"
  root="$RUNNER_TEMP/learn-web-build"
  events="$RUNNER_TEMP/events"
  mkdir -p "$root/baseline" "$root/candidate/$assets/_next/static" "$RUNNER_TEMP/archive/$assets/__learn/$2"
  echo "$2" > "$root/active"
  echo "$2" > "$RUNNER_TEMP/archive/web-history"
  echo "$2" > "$RUNNER_TEMP/archive/$assets/login.html"
  echo archived > "$RUNNER_TEMP/archive/output/source"
  echo "$GITHUB_SHA" > "$root/candidate/$assets/login.html"
  echo rebuilt > "$root/candidate/output/source"
  export DEPLOYMENTS="{\"deployments\":[{\"versions\":$3}]}"
}

# Either revision may have answered the /login probe while traffic is split.
live='{"version_id":"33333333-3333-3333-3333-333333333333","percentage":100}'
for active in "$GITHUB_SHA" "$old"; do
  setup "split-$active" "$active" '[{"percentage":50},{"percentage":50}]'
  if bash "$scripts/roll-web.sh" 2> "$RUNNER_TEMP/error"; then exit 1; fi
  grep -q 'Cloudflare Deployments' "$RUNNER_TEMP/error"
  [[ "$(< "$events")" == list ]]
done

# A zero-percent bridge is valid. Reapply triggers from the live archive.
setup retry "$GITHUB_SHA" "[$live,{\"percentage\":0}]"
export DEPLOYMENTS="{\"result\":$DEPLOYMENTS}"
bash "$scripts/roll-web.sh"
diff -u <(printf '%s\n' list download verify 'triggers archived') "$events"

# A failed trigger deployment must still fail the rerun.
setup interrupted "$GITHUB_SHA" "[$live]"
touch "$RUNNER_TEMP/fail-triggers"
if bash "$scripts/roll-web.sh"; then exit 1; fi
diff -u <(printf '%s\n' list download verify 'triggers archived') "$events"
[[ ! -e .cloudflare/output ]]

# The normal rollout still checks both versions at each traffic share.
setup normal "$old" "[$live]"
bash "$scripts/roll-web.sh"
diff -u <(printf '%s\n' list download upload version version 0 verify verify verify \
  10 verify verify 50 verify verify 100 verify verify verify 'triggers rebuilt') "$events"
