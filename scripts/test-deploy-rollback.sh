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
  local candidate_port=3072
  if [[ $replacement == api-next ]]; then candidate_port=3075; fi
  echo "Testing $scenario from $initial"
  mkdir "$tmp/$scenario"
  cd "$tmp/$scenario"
  cp -R "$root/deploy" .
  mkdir -p releases backups private routing staged/migrations deployment
  # Even a stale marker for this same SHA must disappear before a retry.
  printf '%s\n' "$new" > deployment/complete
  printf '%s\n' "$old" > current
  printf "set \$learn_api %s;\n" "$initial" > routing/active.conf
  printf 'APP_ENV=qa\nLEARN_ADMIN_EMAIL=test@example.invalid\nLEARN_SESSION_KEY=%064d\n' 1 > private/api.env
  touch events startup
  for file in learn migrations/atlas.sum migrations/202612270003_progress_sessions.sql; do
    echo fixture > "staged/$file"
  done

  # Start in the fixture and do not let the applier change to the real host.
  cd() { [[ "$1" == /srv/taskly-learn ]]; }
  flock() { :; }
  mv() {
    if [[ $1 == -T ]]; then shift; fi
    if [[ $2 == deployment/complete ]]; then
      [[ ! -e needs-recovery && $(<current) == "$new" ]] || return 1
    fi
    command mv "$@"
  }
  sleep() {
    case "$1" in
      41) echo drain >> events ;;
      2|4)
        echo "sleep $1" >> startup
        SECONDS=$((SECONDS + $1))
        if [[ $scenario == network-timeout ]]; then SECONDS=$((SECONDS + 95)); fi ;;
    esac
  }
  gateway_revision=$old
  docker() {
    if [[ "${!#}" == 'SELECT 1' ]]; then return 0; fi
    [[ ! -e deployment/complete ]] || return 1
    case "$*" in
      *' --no-deps atlas') echo atlas >> startup ;;
      *' up -d --no-deps --wait --wait-timeout '*)
        while [[ $1 != --wait-timeout ]]; do shift; done
        echo "up $3" >> startup
        echo "$2" >> waits
        local failure='Error response from daemon: failed to set up container networking: '
        failure+='failed to add interface veth111aaaa to sandbox: '
        failure+='failed to get link by name "veth111aaaa": resource temporarily unavailable'
        case "$scenario" in
          network-recovered|network-exhausted|network-timeout)
            if [[ $scenario == network-recovered && $(wc -l < waits) -eq 3 ]]; then return 0; fi
            echo 'fixture-private-detail' >&2
            if [[ $(wc -l < waits) -eq 1 ]]; then printf ' Container taskly-learn-%s-1  ' "$3" >&2; fi
            echo "$failure" >&2
            return 1 ;;
          network-permanent) echo "${failure%:*}: operation not permitted" >&2; return 1 ;;
          network-other) echo 'Error response from daemon: resource temporarily unavailable' >&2; return 1 ;;
          network-mismatch) echo "${failure/veth111aaaa/veth222bbbb}" >&2; return 1 ;;
          network-unhealthy) printf '%s\ncontainer is unhealthy\n' "$failure" >&2; return 1 ;;
          unhealthy) echo 'container is unhealthy' >&2; return 1 ;;
        esac ;;
      *' nginx -s reload')
        if [[ $(read_slot) == "$initial" ]]; then
          echo restore >> events
          [[ $scenario != reload-failed ]] || return 1
          [[ $scenario == wrong-revision ]] || gateway_revision=$old
        else
          gateway_revision=$new
        fi ;;
      *' stop '*)
        echo "stop ${!#}" >> events
        [[ $scenario != stop-failed ]] ;;
      *mysqldump*) echo 'fixture dump' ;;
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
      *:"$candidate_port"/healthz)
        echo "$new"
        [[ $scenario != candidate-health ]] ;;
      *:3073/internal/ready|*:"$candidate_port"/internal/ready)
        cat >/dev/null
        if [[ ${!#} == *:3073/* ]]; then
          case "$scenario" in
            success|candidate-health|gateway-health|network-recovered|stop-failed) ;;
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
  if grep -q 'fixture-private-detail' log; then echo 'Raw Docker output in logs' >&2; return 1; fi
  cat log
  local expected="atlas"$'\n'"up $replacement"
  case "$scenario" in
    network-recovered|network-exhausted)
      expected+=$'\nsleep 2\n'"up $replacement"$'\nsleep 4\n'"up $replacement" ;;
    network-timeout) expected+=$'\nsleep 2' ;;
  esac
  [[ $(<startup) == "$expected" ]] || return 1
  case "$scenario" in
    network-recovered) ;;
    network-exhausted|network-timeout) grep -Fxq 'Candidate startup retry budget exhausted.' log ;;
    network-*|unhealthy) grep -Fxq 'Candidate startup failed outside the retry policy.' log ;;
  esac
  awk '$1 < 1 || $1 > (NR == 1 ? 95 : NR == 2 ? 93 : 89) {exit 1}' waits
  if [[ $scenario == success || $scenario == network-recovered ]]; then
    [[ $status == 0 && $(<current) == "$new" && ! -e needs-recovery ]] || return 1
    cmp current deployment/complete
    [[ -n $(find deployment/complete -perm 0644) ]] || return 1
    [[ $(<events) == $'drain\nstop '"$initial" ]]
  else
    [[ $status == 1 && $(<current) == "$old" && ! -e deployment/complete ]] || return 1
    grep -qx "previous=$old" needs-recovery
    grep -qx "release=$new" needs-recovery
    if [[ $scenario == stop-failed ]]; then
      [[ $(<events) == $'drain\nstop '"$initial" ]]
    elif [[ $scenario == candidate-health || $scenario == network-* || $scenario == unhealthy ]]; then
      [[ $(<routing/active.conf) == "set \$learn_api $initial;" ]] || return 1
      [[ $(<events) == "stop $replacement" ]]
    elif [[ $scenario == restored || $scenario == gateway-health ]]; then
      [[ $(<events) == $'restore\ndrain\nstop '"$replacement" ]]
    else
      [[ $(<events) == restore ]]
    fi
  fi
)

run_case success api api-next
run_case stop-failed api-next api
run_case restored api-next api
run_case reload-failed api api-next
run_case wrong-revision api api-next
run_case failed-health api api-next
run_case candidate-health api api-next
run_case gateway-health api-next api
run_case network-recovered api api-next
run_case network-exhausted api-next api
run_case network-timeout api api-next
run_case network-permanent api-next api
run_case network-other api api-next
run_case network-mismatch api-next api
run_case network-unhealthy api api-next
run_case unhealthy api-next api
