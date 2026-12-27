#!/usr/bin/env bash
# Fixed host script. Never source environment variables or scripts from a release.
set -euo pipefail
umask 077
cd /srv/taskly-learn
exec 9>deploy.lock
flock -n 9 || { echo 'Deployment in progress.' >&2; exit 1; }
[[ ! -e needs-recovery ]] || { echo 'Check the pre-migration backup.' >&2; exit 1; }
if [[ $# == 2 ]] && grep -qx 'APP_ENV=qa' private/api.env; then
  sha=$1
  source_dir=$2
elif [[ $# == 0 ]]; then
  dir=${RUNTIME_DIRECTORY:?}
  [[ -f "$dir/candidate" && ! -L "$dir/candidate" ]] || exit 0
  sha=$(< "$dir/candidate")
  source_dir="$dir/ready-$sha"
else
  echo 'Manual staging is only available on QA.' >&2
  exit 1
fi
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
previous=''
if [[ -e current ]]; then
  previous=$(<current)
  [[ "$previous" =~ ^[0-9a-f]{40}$ ]]
  [[ "$previous" != "$sha" ]] || exit 0
fi
source deploy/gateway.sh
active=$(read_slot)
candidate=$active
if [[ -n "$previous" ]]; then
  # Check the current route before applying migrations or touching the other slot.
  wait_for_gateway "$previous"
  if [[ "$active" == api ]]; then
    candidate=api-next
  else
    candidate=api
  fi
fi
port=3072
if [[ "$candidate" == api-next ]]; then
  port=3074
fi

# Copy only ordinary files into a root-owned staging area. No links or device nodes.
[[ -d "$source_dir" && ! -L "$source_dir" ]]
[[ -d "$source_dir/migrations" && ! -L "$source_dir/migrations" ]]
stage=$(mktemp -d releases/.stage.XXXXXXXX)
mkdir -m 755 "$stage/migrations"
for path in "$source_dir/learn" "$source_dir/migrations/atlas.sum" "$source_dir"/migrations/*.sql; do
  [[ -f "$path" && ! -L "$path" && -s "$path" ]]
  name=${path#"$source_dir"/}
  [[ "$name" =~ ^(learn|migrations/(atlas\.sum|[0-9]+_[a-zA-Z0-9_-]+\.sql))$ ]]
  install -m 0444 "$path" "$stage/$name"
done
chmod 0555 "$stage/learn"
# Allow retry after a preflight failure without replacing an immutable release.
if [[ -e "releases/$sha" ]]; then
  diff -qr "$stage" "releases/$sha"
  rm -r -- "$stage"
else
  mv -T "$stage" "releases/$sha"
fi

files=(-f compose.production.yaml)
compose() {
  docker compose "${files[@]}" "$@"
}
export LEARN_REVISION=$sha
if grep -qx 'APP_ENV=qa' private/api.env; then
  files+=(-f deploy/compose.qa.yaml)
fi
# Pre-session releases may still be current during the first host upgrade.
uses_sessions() {
  [[ -f "releases/$LEARN_REVISION/migrations/202612270003_progress_sessions.sql" ]]
}
if uses_sessions; then
  if ! grep -Eq '^LEARN_SESSION_KEY=[[:xdigit:]]{64}$' private/api.env ||
     ! grep -Eq '^LEARN_ADMIN_EMAIL=[^@[:space:]]+@[^@[:space:]]+$' private/api.env; then
    echo 'Configure LEARN_SESSION_KEY and LEARN_ADMIN_EMAIL before deployment.' >&2
    exit 1
  fi
  if ! LC_ALL=C awk -f deploy/admin-sub.awk private/api.env; then
    echo 'Check APP_ENV and LEARN_ADMIN_SUB before deployment. Production requires a positive user ID.' >&2
    exit 1
  fi
fi
# A failed or interrupted redeployment must not reuse a previous confirmation.
install -d -m 0755 deployment
rm -f deployment/complete
compose up -d --no-recreate --wait --wait-timeout 130 db
compose exec -T db sh -ec 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot' < private/runtime.sql
backup="backups/$(date -u +%Y%m%d%H%M%S)-$sha.sql.gz"
compose exec -T db sh -ec 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb-dump -uroot --single-transaction --databases learn' | gzip > "$backup.tmp"
gzip -t "$backup.tmp"
mv "$backup.tmp" "$backup"
printf 'release=%s\nprevious=%s\nbackup=%s\n' "$sha" "$previous" "$backup" > needs-recovery
# DDL can partially commit. Never retry a failed migration blindly.
compose run --rm -T --no-deps atlas >"backups/$sha.atlas.log" 2>&1
# These tables do not exist on a fresh host until the migration has completed.
if uses_sessions; then
  compose exec -T db sh -ec 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot' <<'SQL'
GRANT INSERT, UPDATE ON learn.question_progress TO 'learn_api'@'%';
GRANT INSERT, UPDATE ON learn.question_daily TO 'learn_api'@'%';
GRANT INSERT, UPDATE, DELETE ON learn.learn_sessions TO 'learn_api'@'%';
SQL
fi
# Older releases must remain deployable before the receipts table exists.
if [[ -f "releases/$sha/migrations/202612280900_question_attempts.sql" ]]; then
  compose exec -T db sh -ec 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot' <<'SQL'
GRANT INSERT, DELETE ON learn.question_attempts TO 'learn_api'@'%';
SQL
fi
verify() {
  local port=$1 observed
  observed=$(health_revision "$port") || return 1
  [[ "$observed" == "$sha" ]] || return 1
  # Only a pre-session release can use the old public catalog probe. Never
  # downgrade the readiness check in response to an error from the new API.
  local path=internal/ready predicate='.status == "ok"'
  if ! uses_sessions; then
    path=api/catalog
    predicate='.subjects | length > 0'
  fi
  # Keep the token out of argv, logs and the public reverse proxy.
  sed -n 's/^LEARN_ORIGIN_TOKEN=/X-Learn-Token: /p' private/api.env |
    curl -fsS --max-time 8 -H @- -H 'CF-Connecting-IP: 127.0.0.1' \
      "http://127.0.0.1:$port/$path" | jq -e "$predicate" >/dev/null
}
start_candidate() {
  # Share the wait budget across attempts. Never retry Atlas or readiness probes.
  local deadline=$((SECONDS + 95)) delay remaining output
  local transient='Error response from daemon: failed to set up container networking: '
  transient+='failed to add interface (veth[[:xdigit:]]+) to sandbox: '
  transient+='failed to get link by name "(veth[[:xdigit:]]+)": resource temporarily unavailable[[:space:]]*$'
  for delay in 0 2 4; do
    if (( delay )); then
      (( SECONDS + delay < deadline )) || break
      echo "Temporary Docker veth failure. Retrying candidate startup in ${delay}s." >&2
      sleep "$delay" || return 1
    fi
    remaining=$((deadline - SECONDS))
    (( remaining > 0 )) || break
    if output=$(compose up -d --no-deps --wait --wait-timeout "$remaining" "$candidate" 2>&1); then
      return 0
    fi
    # Only classify the final error. Never print raw Compose output to the journal.
    if ! [[ ${output##*$'\n'} =~ $transient ]] || [[ ${BASH_REMATCH[1]} != "${BASH_REMATCH[2]}" ]]; then
      echo 'Candidate startup failed outside the retry policy.' >&2
      return 1
    fi
  done
  echo 'Candidate startup retry budget exhausted.' >&2
  return 1
}
drain_and_stop() {
  # Reloaded workers may still have requests using the previous route.
  # Keep their upstream running through the gateway's worker shutdown timeout.
  sleep 41
  compose stop "$1"
}
if ! start_candidate || ! verify "$port"; then
  echo 'Candidate failed readiness. Inspect the schema before resuming.' >&2
  compose stop "$candidate"
  exit 1
fi
if [[ -n "$previous" ]]; then
  write_slot "$candidate"
  if ! reload_gateway || ! wait_for_gateway "$sha" || ! verify 3073; then
    echo 'Restoring the previous route. Inspect the schema before resuming.' >&2
    write_slot "$active"
    if reload_gateway && wait_for_gateway "$previous"; then
      drain_and_stop "$candidate"
    else
      echo 'Could not confirm the previous route. Keeping both API slots running.' >&2
    fi
    exit 1
  fi
  drain_and_stop "$active"
else
  compose up -d --no-deps --no-recreate gateway
  wait_for_gateway "$sha"
  verify 3073
fi
printf '%s\n' "$sha" > current.new
chmod 0644 current.new
install -m 0644 current.new deployment/complete.new
mv current.new current
rm needs-recovery
# Only this last rename authorizes the Web rollout. Keep recovery data private.
mv -T deployment/complete.new deployment/complete
echo "Taskly Learn ready at $sha"
