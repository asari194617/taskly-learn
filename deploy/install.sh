#!/usr/bin/env bash
# Run once as root on Linux, from a reviewed checkout or its deploy/ bundle.
set -euo pipefail
umask 077
environment=${1:?production or qa}
[[ "$environment" == production || "$environment" == qa ]]
[[ $EUID == 0 && $(uname -m) == x86_64 ]]
for tool in openssl docker jq git curl flock; do command -v "$tool" >/dev/null; done
cd "$(dirname "$0")/.."
base=/srv/taskly-learn
install -d -m 0755 "$base" "$base/deploy"
install -d -m 0700 "$base/releases" "$base/backups"
if [[ ! -d "$base/private" ]]; then
  # Keep credentials separate. Only the migration container gets DDL privileges.
  secret=$(mktemp -d "$base/.private.XXXXXXXX")
  root_password=$(openssl rand -hex 32)
  migrate_password=$(openssl rand -hex 32)
  api_password=$(openssl rand -hex 32)
  origin=$(openssl rand -hex 32)
  cat > "$secret/db.env" <<DB
MARIADB_ROOT_PASSWORD=$root_password
MARIADB_ROOT_HOST=localhost
MARIADB_DATABASE=learn
MARIADB_USER=learn_migrate
MARIADB_PASSWORD=$migrate_password
DB
  printf 'ATLAS_URL=maria://learn_migrate:%s@db:3306/learn\n' "$migrate_password" > "$secret/atlas.env"
  cat > "$secret/runtime.sql" <<SQL
CREATE USER IF NOT EXISTS 'learn_api'@'%' IDENTIFIED BY '$api_password';
GRANT SELECT ON learn.* TO 'learn_api'@'%';
SQL
  cat > "$secret/api.env" <<API
APP_ENV=$environment
LEARN_ORIGIN_TOKEN=$origin
DATABASE_DSN=learn_api:$api_password@tcp(db:3306)/learn?parseTime=true&charset=utf8mb4
OPENAI_API_KEY=
COHERE_API_KEY=
DEEPINFRA_API_KEY=
SENTRY_DSN=
DISCORD_WEBHOOK_URL=
API
  if [[ "$environment" == production ]]; then
    echo 'DD_DOGSTATSD_URL=unix:///var/run/datadog/dsd.socket' >> "$secret/api.env"
  else
    mkdir "$secret/no-agent"
  fi
  mv -T "$secret" "$base/private"
fi
grep -qx "APP_ENV=$environment" "$base/private/api.env"
# Support upgrades without rotating the shared origin or existing admin token.
(
  flock -x 9
  if ! grep -q '^LEARN_ADMIN_TOKEN=' "$base/private/api.env"; then
    admin_token=$(openssl rand -hex 32)
    if [[ -n $(tail -c 1 "$base/private/api.env") ]]; then
      printf '\n' >> "$base/private/api.env"
    fi
    printf 'LEARN_ADMIN_TOKEN=%s\n' "$admin_token" >> "$base/private/api.env"
  fi
) 9>> "$base/private/token.lock"
install -m 0644 compose.production.yaml "$base/"
install -m 0644 deploy/{atlas.hcl,nginx.conf} "$base/deploy/"
install -m 0755 deploy/{apply,fetch}.sh "$base/deploy/"
if [[ "$environment" == production ]]; then
  install -m 0644 deploy/taskly-learn.{timer,service} /etc/systemd/system/
  systemctl daemon-reload
else
  install -m 0644 deploy/compose.qa.yaml "$base/deploy/"
fi
echo 'Host files installed. Credentials, Nginx and timer activation are separate steps.'
