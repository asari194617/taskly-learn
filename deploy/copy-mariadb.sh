#!/usr/bin/env bash
# One-time offline data copy after replaying the current release in MySQL.
set -euo pipefail
umask 077
cd /srv/taskly-learn
exec 9>deploy.lock
flock -n 9 || { echo 'Deployment in progress.' >&2; exit 1; }
[[ ! -e needs-recovery && ! -e private/mysql/mariadb-imported ]]
export LEARN_REVISION
LEARN_REVISION=$(<current)
[[ $LEARN_REVISION =~ ^[0-9a-f]{40}$ ]]
source deploy/database.sh

active=$(docker ps -q --filter label=com.docker.compose.project=taskly-learn \
  --filter 'label=com.docker.compose.service=api')
alternate=$(docker ps -q --filter label=com.docker.compose.project=taskly-learn \
  --filter 'label=com.docker.compose.service=api-next')
[[ -z "$active$alternate" ]] || { echo 'Stop both Learn API slots before copying.' >&2; exit 1; }

source_db() {
  docker exec -i taskly-learn-db-1 sh -ec '
    export MYSQL_PWD="${MARIADB_ROOT_PASSWORD:?}"
    exec "$@" -uroot
  ' sh "$@"
}

# Insert parents before children and delete them in reverse order. The Atlas
# history in MySQL comes from its native replay. Keep the original in the dump.
tables=(subjects units questions answers question_progress question_daily question_attempts learn_sessions)
expected=$(printf '%s\n' atlas_schema_revisions "${tables[@]}" | LC_ALL=C sort)
for engine in source target; do
  if [[ $engine == source ]]; then
    observed=$(source_db mariadb -NB learn -e 'SHOW TABLES;' | LC_ALL=C sort)
  else
    observed=$(learn_mysql -NB -e 'SHOW TABLES;' | LC_ALL=C sort)
  fi
  [[ $observed == "$expected" ]] || { echo "Unexpected tables on $engine." >&2; exit 1; }
done
history='SELECT version, applied, total FROM atlas_schema_revisions WHERE error IS NULL ORDER BY version;'
source_history=$(source_db mariadb -NB learn -e "$history")
target_history=$(learn_mysql -NB -e "$history")
[[ -n $source_history && $source_history == "$target_history" ]] ||
  { echo 'Atlas versions differ. Replay the source release on MySQL first.' >&2; exit 1; }
for engine in source target; do
  partial='SELECT COUNT(*) FROM atlas_schema_revisions WHERE error IS NOT NULL OR applied <> total;'
  if [[ $engine == source ]]; then
    [[ $(source_db mariadb -NB learn -e "$partial") == 0 ]]
  else
    [[ $(learn_mysql -NB -e "$partial") == 0 ]]
  fi
done

backup="backups/mariadb-cutover-$(date -u +%Y%m%d%H%M%S)-$LEARN_REVISION.sql.gz"
temp=$(mktemp backups/.mariadb-cutover.XXXXXXXX)
trap 'rm -f -- "$temp"' EXIT
source_db mariadb-dump --single-transaction --hex-blob --databases learn | gzip > "$temp"
gzip -t "$temp"
mv -T "$temp" "$backup"

# Keep MySQL's strict SQL mode and foreign key checks enabled. Import only the
# data statements, omitting the MariaDB-specific dump header and session setup.
(
  printf 'SET time_zone = "+00:00";\nSTART TRANSACTION;\n'
  for ((i=${#tables[@]}-1; i>=0; i--)); do
    printf "DELETE FROM \`%s\`;\n" "${tables[i]}"
  done
  source_db mariadb-dump --skip-opt --single-transaction --quick --hex-blob \
    --complete-insert --extended-insert --skip-triggers --no-create-info \
    --default-character-set=utf8mb4 learn "${tables[@]}" |
    awk '/^INSERT INTO /'
  printf 'COMMIT;\n'
) | learn_mysql

counts=$(printf "SELECT COUNT(*) FROM \`%s\`;\n" "${tables[@]}")
before=$(source_db mariadb -NB learn -e "$counts")
after=$(learn_mysql -NB -e "$counts")
[[ $before == "$after" ]] || { echo 'MariaDB and MySQL row counts differ.' >&2; exit 1; }
printf '%s\n' "$backup" > private/mysql/mariadb-imported
echo 'Copied and verified Learn table counts. Retained the MariaDB backup.'
