#!/usr/bin/env bash
# Shared by the host installer and release applier under deploy.lock.
# shellcheck disable=SC2016
read_slot() {
  case "$(< routing/active.conf)" in
    'set $learn_api api;') echo api ;;
    'set $learn_api api-next;') echo api-next ;;
    *) echo 'Invalid Taskly Learn gateway route.' >&2; return 1 ;;
  esac
}

# shellcheck disable=SC2016
write_slot() {
  local slot=$1
  [[ "$slot" == api || "$slot" == api-next ]] || return 1
  printf 'set $learn_api %s;\n' "$slot" > routing/active.new
  chmod 0644 routing/active.new
  mv -T routing/active.new routing/active.conf
}

health_revision() {
  curl --fail --silent --max-time 5 -o /dev/null \
    --write-out '%header{x-learn-revision}' "http://127.0.0.1:$1/healthz"
}

wait_for_gateway() {
  local revision=$1 observed
  for ((attempt=0; attempt<15; attempt++)); do
    # curl can print the revision header even if the request ultimately failed.
    if observed=$(health_revision 3073) && [[ "$observed" == "$revision" ]]; then
      return 0
    fi
    sleep 1
  done
  echo "Taskly Learn gateway did not reach $revision." >&2
  return 1
}

reload_gateway() {
  compose exec -T gateway nginx -t && compose exec -T gateway nginx -s reload
}
