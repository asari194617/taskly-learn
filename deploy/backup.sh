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
source deploy/database.sh

dir=backups/scheduled
[[ -d "$dir" && ! -L "$dir" ]] || { echo 'Missing backup directory.' >&2; exit 1; }
backup="$dir/$(date -u +%Y%m%d%H%M%S)-$LEARN_REVISION.sql.gz"
[[ ! -e "$backup" && ! -L "$backup" ]] || { echo 'Backup already exists.' >&2; exit 1; }
write_backup "$backup"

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
