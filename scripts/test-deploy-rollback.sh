#!/usr/bin/env bash
# Exercise the host applier in a temporary QA directory, without Docker or network.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
old=$(printf 'a%.0s' {1..40})
new=$(printf 'b%.0s' {1..40})

# The stub functions are called by the sourced applier and gateway scripts.
# shellcheck disable=SC2329
run_case() (
  local scenario=$1 initial=$2 replacement=$3
  echo "Testing $scenario from $initial"
  mkdir "$tmp/$scenario"
  cd "$tmp/$scenario"
  cp -R "$root/deploy" .
  mkdir -p releases backups private routing staged/migrations
  printf '%s\n' "$old" > current
  printf "set \$learn_api %s;\n" "$initial" > routing/active.conf
  printf 'APP_ENV=qa\nLEARN_ADMIN_EMAIL=test@example.invalid\nLEARN_SESSION_KEY=%064d\n' 1 > private/api.env
  touch private/runtime.sql events
  for file in learn migrations/atlas.sum migrations/202612270003_progress_sessions.sql; do
    echo fixture > "staged/$file"
  done

  # Start in the fixture and do not let the applier change to the real host.
  cd() { [[ "$1" == /srv/taskly-learn ]]; }
  flock() { :; }
  mv() { if [[ $1 == -T ]]; then shift; fi; command mv "$@"; }
  sleep() { if [[ $1 == 41 ]]; then echo drain >> events; fi; }
  gateway_revision=$old
  docker() {
    case "$*" in
      *' nginx -s reload')
        if [[ $(read_slot) == "$initial" ]]; then
          echo restore >> events
          [[ $scenario != reload-failed ]] || return 1
          [[ $scenario == wrong-revision ]] || gateway_revision=$old
        else
          gateway_revision=$new
        fi ;;
      *' stop '*) echo "stop ${!#}" >> events ;;
      *mariadb-dump*) echo 'fixture dump' ;;
    esac
  }
  curl() {
    case "${!#}" in
      *:3073/healthz)
        echo "$gateway_revision"
        # Let wait_for_gateway pass, then fail the independent verification.
        if [[ $scenario == gateway-health && $gateway_revision == "$new" ]]; then
          [[ ! -e seen-new ]] || return 1
          touch seen-new
        fi
        if [[ $scenario == failed-health && -s events ]]; then return 1; fi ;;
      */healthz)
        echo "$new"
        [[ $scenario != candidate-health ]] ;;
      */internal/ready)
        cat >/dev/null
        if [[ ${!#} == *:3073/* ]]; then
          case "$scenario" in
            success|candidate-health|gateway-health) ;;
            *) return 1 ;;
          esac
        fi
        echo '{"status":"ok"}' ;;
      *) return 1 ;;
    esac
  }

  # Do not invoke the applier in an if-clause, which would suppress errexit.
  set +e
  # shellcheck disable=SC1091
  (source deploy/apply.sh "$new" "$PWD/staged") > log 2>&1
  status=$?
  set -e
  cat log
  if [[ $scenario == success ]]; then
    [[ $status == 0 && $(<current) == "$new" && ! -e needs-recovery ]] || return 1
    [[ $(<events) == $'drain\nstop '"$initial" ]]
  else
    [[ $status == 1 && $(<current) == "$old" ]] || return 1
    grep -qx "previous=$old" needs-recovery
    grep -qx "release=$new" needs-recovery
    if [[ $scenario == candidate-health ]]; then
      [[ $(<events) == "stop $replacement" ]]
    elif [[ $scenario == restored || $scenario == gateway-health ]]; then
      [[ $(<events) == $'restore\ndrain\nstop '"$replacement" ]]
    else
      [[ $(<events) == restore ]]
    fi
  fi
)

run_case success api api-next
run_case restored api-next api
run_case reload-failed api api-next
run_case wrong-revision api api-next
run_case failed-health api api-next
run_case candidate-health api api-next
run_case gateway-health api-next api
