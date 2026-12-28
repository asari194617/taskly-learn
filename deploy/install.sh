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
install -d -m 0755 "$base" "$base/deploy" "$base/deployment"
# Keep environment and scripts consistent with respect to an in-flight apply.
exec 9>"$base/deploy.lock"
flock -n 9 || { echo 'Deployment in progress.' >&2; exit 1; }
install -d -m 0700 "$base/releases" "$base/backups"
install -d -m 0700 "$base/backups/scheduled"
for file in api.env atlas.env client.cnf compose.env; do
  [[ -s "$base/private/mysql/$file" ]] ||
    { echo 'Provision the shared MySQL database before installing.' >&2; exit 1; }
done
if [[ ! -f "$base/private/api.env" ]]; then
  secret=$(mktemp "$base/private/api.env.XXXXXXXX")
  origin=$(openssl rand -hex 32)
  cat > "$secret" <<API
APP_ENV=$environment
LEARN_ORIGIN_TOKEN=$origin
SAKURA_AI_ENGINE_API_KEY=
OPENAI_API_KEY=
SENTRY_DSN=
DISCORD_WEBHOOK_URL=
API
  if [[ "$environment" == production ]]; then
    echo 'DD_DOGSTATSD_URL=unix:///var/run/datadog/dsd.socket' >> "$secret"
  fi
  mv -T "$secret" "$base/private/api.env"
fi
grep -qx "APP_ENV=$environment" "$base/private/api.env"
# Never rotate a key on reinstall. Validate before replacing the original env file.
api_env="$base/private/api.env"
next=$(mktemp "$base/private/api.env.XXXXXXXX")
trap 'rm -f -- "$next"' EXIT
# Keep credentials for the shared database in its separate file.
awk '!/^(LEARN_ADMIN_TOKEN|DATABASE_DSN)=/' "$api_env" > "$next"
if ! grep -q '^LEARN_SESSION_KEY=' "$next"; then
  key=$(openssl rand -hex 32)
  printf 'LEARN_SESSION_KEY=%s\n' "$key" >> "$next"
fi
if [[ $(grep -c '^LEARN_SESSION_KEY=' "$next") != 1 ]] ||
   ! grep -Eq '^LEARN_SESSION_KEY=[[:xdigit:]]{64}$' "$next"; then
  echo 'Expected one existing 64-hex LEARN_SESSION_KEY. Refusing to rotate it.' >&2
  exit 1
fi
if ! grep -q '^LEARN_ADMIN_EMAIL=' "$next"; then
  email=
  if [[ "$environment" == qa ]]; then
    # Valid syntax, intentionally not a deliverable or production identity.
    email="$(openssl rand -hex 16)@example.invalid"
  fi
  printf 'LEARN_ADMIN_EMAIL=%s\n' "$email" >> "$next"
fi
if [[ "$environment" == production ]] && ! grep -q '^LEARN_ADMIN_SUB=' "$next"; then
  printf 'LEARN_ADMIN_SUB=\n' >> "$next"
fi
mv -T "$next" "$api_env"
install -m 0644 compose.production.yaml "$base/"
install -m 0644 deploy/{admin-sub.awk,atlas.hcl,database.sh,gateway.conf,gateway.sh} "$base/deploy/"
install -m 0755 deploy/{apply,backup,fetch,protect-memory}.sh "$base/deploy/"
if [[ "$environment" == production ]]; then
  install -m 0644 deploy/taskly-learn.{timer,service} /etc/systemd/system/
  install -m 0644 deploy/taskly-learn-backup.{timer,service} /etc/systemd/system/
  systemctl daemon-reload
else
  install -d -m 0700 "$base/private/no-agent"
  install -m 0644 deploy/compose.qa.yaml "$base/deploy/"
fi
# Bootstrapping the gateway leaves the current API and the host Nginx route live.
install -d -m 0755 "$base/routing"
if [[ -f "$base/current" ]]; then
  export LEARN_REVISION
  LEARN_REVISION=$(< "$base/current")
  [[ "$LEARN_REVISION" =~ ^[0-9a-f]{40}$ ]]
  (
    cd "$base"
    source deploy/database.sh
    source deploy/gateway.sh
    [[ -e routing/active.conf ]] || write_slot api
    compose up -d --no-deps --no-recreate gateway
    wait_for_gateway "$LEARN_REVISION"
  )
else
  (cd "$base"; source deploy/gateway.sh; [[ -e routing/active.conf ]] || write_slot api)
fi
install -m 0644 deploy/nginx.conf "$base/deploy/"
echo 'Host files installed. Configure LEARN_ADMIN_EMAIL and provider credentials before activation.'
if [[ "$environment" == production ]]; then
  echo 'Also set LEARN_ADMIN_SUB to the Taskly user ID of the same administrator.'
fi
