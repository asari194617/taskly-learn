#!/usr/bin/env bash
# Run the installed host script only, independently of release polling.
set -euo pipefail
umask 077
export LC_ALL=C
cd /srv/taskly-learn
exec 9<deploy.lock
flock -w 600 9 || { echo 'Timed out waiting for deployment.' >&2; exit 1; }
[[ ! -e needs-recovery ]] || { echo 'A deployment needs operator review.' >&2; exit 1; }
export LEARN_REVISION
LEARN_REVISION=$(<current)
[[ "$LEARN_REVISION" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid current revision.' >&2; exit 1; }
files=(-f compose.production.yaml)
if grep -qx 'APP_ENV=qa' private/api.env; then
  files+=(-f deploy/compose.qa.yaml)
fi

dir=backups/scheduled
[[ -d "$dir" && ! -L "$dir" ]] || { echo 'Missing backup directory.' >&2; exit 1; }
backup="$dir/$(date -u +%Y%m%d%H%M%S)-$LEARN_REVISION.sql.gz"
[[ ! -e "$backup" && ! -L "$backup" ]] || { echo 'Backup already exists.' >&2; exit 1; }
tmp=$(mktemp "$dir/.dump.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
docker compose "${files[@]}" exec -T db sh -ec \
  'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb-dump -uroot --single-transaction --databases learn' |
  gzip > "$tmp"
# Fully decompress to verify the checksum and reject an empty successful dump.
bytes=$(gzip -dc "$tmp" | wc -c)
(( bytes > 0 )) || { echo 'Empty database dump.' >&2; exit 1; }
mv "$tmp" "$backup"

# Rotate only completed scheduled dumps. Pre-migration snapshots live one level up.
keep=28
saved=()
for path in "$dir"/*.sql.gz; do
  [[ -f "$path" && ! -L "$path" && ${path##*/} =~ ^[0-9]{14}-[0-9a-f]{40}\.sql\.gz$ ]] || continue
  saved+=("$path")
done
for ((i=0; i<${#saved[@]}-keep; i++)); do
  [[ "${saved[i]}" < "$backup" ]] || break
  rm -- "${saved[i]}"
done
echo "Verified $backup"
