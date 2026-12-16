#!/usr/bin/env bash
# Encrypted database backup. Needs pg_dump, openssl, DATABASE_URL and BACKUP_PASSPHRASE.
# Usage: backup.sh [folder]   Set retention on the storage that holds the folder (see docs/DEPLOYMENT_GUIDE.md).
set -euo pipefail
: "${DATABASE_URL:?}" "${BACKUP_PASSPHRASE:?}"
dir=${1:-./backups}
umask 077
mkdir -p "$dir"
out="$dir/healthician-$(date -u +%Y%m%dT%H%M%SZ).dump.enc"
# Written under a temporary name first, so a file ending in .enc is always complete.
pg_dump --format=custom --no-owner "$DATABASE_URL" | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE -out "$out.part"
mv "$out.part" "$out"
echo "saved $out"
