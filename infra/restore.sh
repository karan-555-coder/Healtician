#!/usr/bin/env bash
# Restores a backup into an EMPTY database named by TARGET_DATABASE_URL.
# Usage: restore.sh file.dump.enc
set -euo pipefail
: "${TARGET_DATABASE_URL:?}" "${BACKUP_PASSPHRASE:?}"
file=${1:?give the backup file}
tables=$(psql "$TARGET_DATABASE_URL" -Atc "select count(*) from pg_tables where schemaname='public'")
[ "$tables" = 0 ] || { echo "The target already has $tables tables. Restore into an empty database."; exit 1; }
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$file" | pg_restore --no-owner --exit-on-error --single-transaction -d "$TARGET_DATABASE_URL"
psql "$TARGET_DATABASE_URL" -Atc "select 'restored: ' || (select count(*) from users) || ' users, ' || (select count(*) from bookings) || ' bookings'"
