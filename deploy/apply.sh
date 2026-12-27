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
compose up -d --wait --wait-timeout 130 db
compose exec -T db sh -ec 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot' < private/runtime.sql
backup="backups/$(date -u +%Y%m%d%H%M%S)-$sha.sql.gz"
compose exec -T db sh -ec 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb-dump -uroot --single-transaction --databases learn' | gzip > "$backup.tmp"
gzip -t "$backup.tmp"
mv "$backup.tmp" "$backup"
printf 'release=%s\nprevious=%s\nbackup=%s\n' "$sha" "$previous" "$backup" > needs-recovery
# DDL can partially commit. Never retry a failed migration blindly.
compose run --rm -T --no-deps atlas >"backups/$sha.atlas.log" 2>&1
verify() {
  compose up -d --no-deps --wait --wait-timeout 95 api || return 1
  local revision
  revision=$(curl --fail --silent --max-time 5 -o /dev/null \
    --write-out '%header{x-learn-revision}' http://127.0.0.1:3072/healthz) || return 1
  [[ "$revision" == "$LEARN_REVISION" ]] || return 1
  # Verify actual grants and curriculum without exposing the token in argv.
  sed -n 's/^LEARN_ORIGIN_TOKEN=/X-Learn-Token: /p' private/api.env |
    curl -fsS --max-time 8 -H @- -H 'CF-Connecting-IP: 127.0.0.1' \
      http://127.0.0.1:3072/api/catalog | jq -e '.subjects | length > 0' >/dev/null
}
if ! verify; then
  if [[ -n "$previous" ]]; then
    echo 'Restoring previous API. Inspect the schema before resuming.' >&2
    LEARN_REVISION=$previous
    verify
  else
    compose stop api
  fi
  exit 1
fi
printf '%s\n' "$sha" > current.new
chmod 0644 current.new
mv current.new current
rm needs-recovery
echo "Taskly Learn ready at $sha"
