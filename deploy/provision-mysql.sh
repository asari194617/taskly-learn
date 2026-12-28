#!/usr/bin/env bash
# Create only the Learn schema and its two users on an existing MySQL container.
set -euo pipefail
umask 077
container=${1:?MySQL container name}
network=${2:?Docker network}
[[ $# == 2 && $EUID == 0 ]]
[[ $container =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ && $network =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]

base=/srv/taskly-learn
install -d -m 0755 "$base"
exec 9>>"$base/deploy.lock"
flock -n 9 || { echo 'Deployment in progress.' >&2; exit 1; }
install -d -m 0700 "$base/private"
[[ ! -e "$base/private/mysql" ]] || { echo 'MySQL credentials already exist.' >&2; exit 1; }
docker network inspect -f '{{range .Containers}}{{println .Name}}{{end}}' "$network" |
  grep -Fx "$container" >/dev/null

admin() {
  docker exec -i "$container" sh -ec '
    export MYSQL_PWD="${MYSQL_ROOT_PASSWORD:?}"
    exec mysql -uroot --batch --skip-column-names
  '
}
version=$(admin <<<'SELECT VERSION();')
[[ $version == 8.4.* ]] || { echo 'Expected MySQL 8.4.' >&2; exit 1; }
existing=$(admin <<'SQL'
SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = 'learn';
SELECT User FROM mysql.user WHERE User IN ('learn_api', 'learn_migrate');
SQL
)
[[ -z "$existing" ]] || { echo 'A Learn database or user already exists.' >&2; exit 1; }

stage=$(mktemp -d "$base/private/.mysql.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
migrate_password=$(openssl rand -hex 32)
api_password=$(openssl rand -hex 32)
printf 'LEARN_MYSQL_NETWORK=%s\n' "$network" > "$stage/compose.env"
printf 'ATLAS_URL=mysql://learn_migrate:%s@%s:3306/learn\n' "$migrate_password" "$container" > "$stage/atlas.env"
printf 'DATABASE_DSN=learn_api:%s@tcp(%s:3306)/learn?parseTime=true&charset=utf8mb4\n' \
  "$api_password" "$container" > "$stage/api.env"
cat > "$stage/client.cnf" <<CNF
[client]
host=$container
port=3306
protocol=tcp
user=learn_migrate
password=$migrate_password
default-character-set=utf8mb4
CNF

admin <<SQL
CREATE DATABASE learn CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE USER 'learn_migrate'@'%' IDENTIFIED BY '$migrate_password';
CREATE USER 'learn_api'@'%' IDENTIFIED BY '$api_password';
GRANT ALL PRIVILEGES ON learn.* TO 'learn_migrate'@'%' WITH GRANT OPTION;
GRANT SELECT ON learn.* TO 'learn_api'@'%';
SQL
mv -T "$stage" "$base/private/mysql"
echo 'Provisioned the Learn database and its schema-scoped users.'
