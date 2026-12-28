#!/usr/bin/env bash
# Apply the host and container reservations without restarting live services.
set -euo pipefail
umask 077
[[ $EUID == 0 ]]
cd /srv/taskly-learn
exec 9>deploy.lock
flock -n 9 || { echo 'Deployment or backup in progress.' >&2; exit 1; }
if ! grep -qx 'APP_ENV=production' private/api.env ||
   [[ $(stat -fc %T /sys/fs/cgroup) != cgroup2fs || $(docker info --format '{{.CgroupDriver}}') != systemd ]]; then
  echo 'Expected the production host with cgroup v2 and the Docker systemd driver.' >&2
  exit 1
fi
systemctl is-active --quiet nginx.service
export LEARN_REVISION
LEARN_REVISION=$(<current)
[[ "$LEARN_REVISION" =~ ^[0-9a-f]{40}$ ]]
compose() { docker compose -f compose.production.yaml "$@"; }

# Allow for both API slots during a rollout and the shared host Nginx service.
nginx_bytes=$((32 * 1024 * 1024))
slice_bytes=$((256 * 1024 * 1024))
reservations=$(compose config --format json --no-env-resolution |
  jq -ce --argjson available "$((slice_bytes - nginx_bytes))" '
    [.services | .db, .gateway, .api, .["api-next"]] | map(.mem_reservation | tonumber) |
    select(all(.[]; . > 0) and add <= $available)')

raise_memory_low() {
  local unit=$1 minimum=$2 current
  current=$(systemctl show --property=MemoryLow --value "$unit")
  [[ "$current" == infinity ]] && return 0
  [[ "$current" =~ ^[0-9]+$ ]]
  if ((current < minimum)); then
    systemctl set-property "$unit" "MemoryLow=$minimum"
  fi
}
raise_memory_low system.slice "$slice_bytes"
raise_memory_low nginx.service "$nginx_bytes"

services=(db gateway api api-next)
for index in "${!services[@]}"; do
  service=${services[index]}
  minimum=$(jq -r ".[$index]" <<< "$reservations")
  id=$(compose ps --all --quiet "$service")
  [[ -n "$id" ]] || continue
  [[ "$id" =~ ^[a-f0-9]{64}$ ]]
  current=$(docker inspect --format '{{.HostConfig.MemoryReservation}}' "$id")
  if ((current < minimum)); then
    docker update --memory-reservation "$minimum" "$id" >/dev/null
  fi
done
echo 'Taskly Learn memory reservations applied.'
