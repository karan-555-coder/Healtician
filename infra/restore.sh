#!/usr/bin/env bash
# Restores a backup into an EMPTY cluster named by TARGET_DATABASE_URL. Needs mongorestore, mongosh and openssl.
# The database keeps the name it had, so TARGET_DATABASE_URL must use that name too.
# Usage: restore.sh file.archive.enc
set -euo pipefail
: "${TARGET_DATABASE_URL:?}" "${BACKUP_PASSPHRASE:?}"
file=${1:?give the backup file}
found=$(mongosh "$TARGET_DATABASE_URL" --quiet --eval 'db.getCollectionNames().length')
[ "$found" = 0 ] || { echo "The target already has $found collections. Restore into an empty database."; exit 1; }
# Without the database name: mongorestore takes it from the backup.
conf=$(mktemp); trap 'rm -f "$conf"' EXIT
printf 'uri: "%s"\n' "$(printf '%s' "$TARGET_DATABASE_URL" | sed -E 's#^(mongodb(\+srv)?://[^/]+/)[^?]*#\1#')" > "$conf"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$file" | mongorestore --quiet --config="$conf" --archive --gzip --stopOnError
mongosh "$TARGET_DATABASE_URL" --quiet --eval 'print("restored: " + db.users.countDocuments() + " users, " + db.bookings.countDocuments() + " bookings")'
