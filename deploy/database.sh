# shellcheck shell=bash
# Shared Compose options and schema-scoped client commands for host operations.
compose() {
  local files=(-f compose.production.yaml)
  if grep -qx 'APP_ENV=qa' private/api.env; then
    files+=(-f deploy/compose.qa.yaml)
  fi
  docker compose --env-file private/mysql/compose.env "${files[@]}" "$@"
}

learn_mysql() {
  compose run --rm -T --no-deps mysql mysql \
    --defaults-file=/run/learn-mysql.cnf --database=learn "$@"
}

grant_api_writes() {
  if [[ -f "releases/$LEARN_REVISION/migrations/202612270003_progress_sessions.sql" ]]; then
    learn_mysql --batch <<'SQL'
GRANT INSERT, UPDATE ON learn.question_progress TO 'learn_api'@'%';
GRANT INSERT, UPDATE ON learn.question_daily TO 'learn_api'@'%';
GRANT INSERT, UPDATE, DELETE ON learn.learn_sessions TO 'learn_api'@'%';
SQL
  fi
  if [[ -f "releases/$LEARN_REVISION/migrations/202612280900_question_attempts.sql" ]]; then
    learn_mysql --batch <<'SQL'
GRANT INSERT, DELETE ON learn.question_attempts TO 'learn_api'@'%';
SQL
  fi
  if [[ -f "releases/$LEARN_REVISION/migrations/202612280902_grading_cache.sql" ]]; then
    learn_mysql --batch <<'SQL'
GRANT INSERT, UPDATE, DELETE ON learn.grading_cache TO 'learn_api'@'%';
SQL
  fi
}

write_backup() (
  local backup=$1 tmp bytes
  tmp=$(mktemp "${backup%/*}/.dump.XXXXXXXX")
  trap 'rm -f -- "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM
  compose run --rm -T --no-deps mysql mysqldump --defaults-file=/run/learn-mysql.cnf \
    --single-transaction --no-tablespaces --set-gtid-purged=OFF --databases learn |
    gzip > "$tmp"
  bytes=$(gzip -dc "$tmp" | wc -c)
  (( bytes > 0 )) || { echo 'Empty database dump.' >&2; exit 1; }
  mv "$tmp" "$backup"
)
