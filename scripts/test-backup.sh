#!/usr/bin/env bash
# Exercise the host script with a disposable directory and no Docker access.
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
sed 's|^cd /srv/taskly-learn$|cd .|' deploy/backup.sh > "$root/backup.sh"
mkdir "$root/deploy"
cp deploy/database.sh "$root/deploy/"
grep -Fqx 'cd .' "$root/backup.sh"
cd "$root"
export REAL_GZIP
REAL_GZIP=$(command -v gzip)
mkdir -p bin private backups/scheduled
echo marker > deploy.lock
sha=1234567890abcdef1234567890abcdef12345678
echo "$sha" > current
echo APP_ENV=production > private/api.env
cat > bin/flock <<'STUB'
#!/usr/bin/env bash
read -r marker <&9
[[ "$*" == '-w 600 9' && $marker == marker ]] || exit 2
[[ ${FAIL:-} != lock ]]
STUB
cat > bin/date <<'STUB'
#!/usr/bin/env bash
echo "${STAMP:?}"
STUB
cat > bin/docker <<'STUB'
#!/usr/bin/env bash
set -eu
echo "$*" >> calls
[[ "$LEARN_REVISION" == "$(<current)" ]] || exit 1
[[ "$*" == 'compose --env-file private/mysql/compose.env -f compose.production.yaml '*'run --rm -T --no-deps mysql mysqldump --defaults-file=/run/learn-mysql.cnf --single-transaction --no-tablespaces --set-gtid-purged=OFF --databases learn' ]] || exit 1
if [[ ${FAIL:-} != empty ]]; then echo "DATA $STAMP"; fi
[[ ${FAIL:-} != dump ]]
STUB
cat > bin/gzip <<'STUB'
#!/usr/bin/env bash
if [[ ${FAIL:-} == corrupt && $# == 0 ]]; then cat; else exec "$REAL_GZIP" "$@"; fi
STUB
chmod +x bin/*
export PATH="$PWD/bin:$PATH"
export STAMP=20261228121500
dir=backups/scheduled
prior="backups/20261227010000-$sha.sql.gz"
echo untouched > "$prior"
ln -s "../../$prior" "$dir/20261227000000-$sha.sql.gz"
touch "$dir/manual.sql.gz"
for ((i=0; i<28; i++)); do
  touch "$dir/$(printf '202612270100%02d' "$i")-$sha.sql.gz"
done
expect_failure() {
  if FAIL=$1 bash backup.sh; then echo "Expected failure for $1" >&2; exit 1; fi
  [[ ! -e "$dir/$STAMP-$sha.sql.gz" && -e "$dir/20261227010000-$sha.sql.gz" ]] || exit 1
  ! compgen -G "$dir/.dump.*" >/dev/null || exit 1
}
expect_failure lock
touch needs-recovery
expect_failure recovery
[[ ! -e calls ]] || exit 1
rm needs-recovery
expect_failure dump
expect_failure empty
expect_failure corrupt
bash backup.sh
file="$dir/$STAMP-$sha.sql.gz"
[[ $(gzip -dc "$file") == "DATA $STAMP" && -n $(find "$file" -perm 0600) ]] || exit 1
[[ ! -e "$dir/20261227010000-$sha.sql.gz" && -e "$dir/20261227010001-$sha.sql.gz" ]] || exit 1
if grep -q compose.qa calls; then exit 1; fi

# Unchanged revision and a later timestamp must produce a new backup on QA too.
echo APP_ENV=qa > private/api.env
STAMP=20261228181500
bash backup.sh
grep -q -- '-f deploy/compose.qa.yaml' calls
[[ -f "$file" && $(gzip -dc "$dir/$STAMP-$sha.sql.gz") == "DATA $STAMP" ]] || exit 1
[[ ! -e "$dir/20261227010001-$sha.sql.gz" && -e "$dir/20261227010002-$sha.sql.gz" ]] || exit 1
[[ -L "$dir/20261227000000-$sha.sql.gz" && -e "$dir/manual.sql.gz" && $(<"$prior") == untouched ]] || exit 1
echo 'Scheduled backup checks passed.'
