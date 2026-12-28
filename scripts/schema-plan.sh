#!/usr/bin/env bash
# Replay the PR base and preview only the new migrations. Never takes a live DSN.
set -euo pipefail
export LC_ALL=C
shopt -s nullglob dotglob

base=${1:?base migrations directory}
candidate=${2:?candidate migrations directory}
plan=${3:?plan output file}
atlas_image=arigaio/atlas:1.4.8-community@sha256:cabe8ac76d58aaba8776e505e3c951adb5238cef8c4f0d91865c5ab5df70d56f

fail() {
  echo "$1" >&2
  exit 1
}

# An updated atlas.sum alone must never legitimize edits to deployed files.
[[ -d $candidate && ! -L $candidate && -f $candidate/atlas.sum ]] || fail 'Missing migrations or atlas.sum'
previous=''
for path in "$candidate"/*; do
  [[ -f $path && ! -L $path ]] || fail 'Only regular files are allowed'
  file=${path##*/}
  [[ $file == atlas.sum ]] && continue
  [[ $file =~ ^[0-9]{12}_[a-z0-9_]+\.sql$ ]] || fail 'Expected YYYYMMDDHHMM_name.sql'
  version=${file%%_*}
  [[ $version > $previous ]] || fail "Duplicate migration version $version"
  previous=$version
done
[[ -n $previous ]] || fail 'No migrations found'

updates=("$candidate"/*.sql)
index=0
for path in "$base"/*.sql; do
  file=${path##*/}
  [[ ${updates[$index]:-} == "$candidate/$file" ]] ||
    fail "Migrations are append-only. Check $file"
  if ! cmp -s "$path" "$candidate/$file"; then
    # The MySQL cutover replays this equivalent TEXT default on a new DB.
    [[ $file == 202612280001_exercise_formats.sql ]] ||
      fail "Migrations are append-only. Check $file"
    sed "s/^    ADD COLUMN passage TEXT NOT NULL DEFAULT '',$/    ADD COLUMN passage TEXT NOT NULL DEFAULT (''),/" "$path" |
      cmp -s - "$candidate/$file" ||
      fail "Migrations are append-only. Check $file"
  fi
  index=$((index + 1))
done

# Only the disposable DB and Atlas share loopback. No published port or secrets.
db=$(docker run --detach --rm --network none \
  -e MYSQL_DATABASE=learn -e MYSQL_USER=learn -e MYSQL_PASSWORD=learn_dev \
  -e MYSQL_RANDOM_ROOT_PASSWORD=1 mysql:8.4)
trap 'docker stop -t 5 "$db" >/dev/null' EXIT

sql() {
  docker exec "$db" mysql -h 127.0.0.1 -ulearn -plearn_dev -NB learn -e "$1"
}

until sql 'SELECT 1' >/dev/null 2>&1; do
  (( SECONDS < 120 )) || fail 'MySQL did not start'
  sleep 1
done

migrate() {
  local dir=$1 action=$2
  shift 2
  docker run --rm --network "container:$db" --read-only --security-opt=no-new-privileges \
    -v "$(cd "$dir" && pwd -P):/migrations:ro" "$atlas_image" \
    migrate "$action" --dir file:///migrations "$@"
}

options=(--url mysql://learn:learn_dev@127.0.0.1:3306/learn --tx-mode none)
migrate "$candidate" validate
if (( index )); then
  migrate "$candidate" apply "$index" "${options[@]}" >/dev/null
fi
migrate "$candidate" apply "${options[@]}" --dry-run > "$plan"
migrate "$candidate" apply "${options[@]}" >/dev/null

# A unique key guarantees at most one model. Verify existence after seeding.
missing=$(sql 'SELECT COUNT(*) FROM questions AS q
  LEFT JOIN answers AS a ON a.question_id = q.id AND a.position = 0
  WHERE a.question_id IS NULL')
[[ $missing == 0 ]] || fail 'Each question needs a model answer at position 0'
