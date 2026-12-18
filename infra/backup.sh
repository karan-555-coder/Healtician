#!/usr/bin/env bash
# Encrypted database backup. Needs mongodump (MongoDB Database Tools), openssl, DATABASE_URL and BACKUP_PASSPHRASE.
# Usage: backup.sh [folder]   Set retention on the storage that holds the folder (see docs/DEPLOYMENT_GUIDE.md).
set -euo pipefail
: "${DATABASE_URL:?}" "${BACKUP_PASSPHRASE:?}"
dir=${1:-./backups}
umask 077
mkdir -p "$dir"
out="$dir/glocal-health-$(date -u +%Y%m%dT%H%M%SZ).archive.enc"
# The address goes in a file, so the password does not show in the process list.
conf=$(mktemp); trap 'rm -f "$conf"' EXIT
printf 'uri: "%s"\n' "$DATABASE_URL" > "$conf"
# Written under a temporary name first, so a file ending in .enc is always complete.
mongodump --quiet --config="$conf" --archive --gzip | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE -out "$out.part"
mv "$out.part" "$out"
echo "saved $out"
