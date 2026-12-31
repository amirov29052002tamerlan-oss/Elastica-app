#!/bin/sh
# One encrypted copy of the database.
#   DATABASE_URL, BACKUP_PASSPHRASE   required
#   BACKUP_S3_BUCKET + S3_ENDPOINT    where to; or BACKUP_DIR for a local folder
#   BACKUP_KEEP_DAYS                  older copies are deleted (30)
set -eu
: "${DATABASE_URL:?}" "${BACKUP_PASSPHRASE:?}"
keep="${BACKUP_KEEP_DAYS:-30}"
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GNUPGHOME="$tmp/gnupg"
mkdir -p "$GNUPGHOME"

name="elastica-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
pg_dump --format=custom --no-owner --no-privileges --file="$tmp/dump" "$DATABASE_URL"
pg_restore --list "$tmp/dump" >/dev/null # a truncated dump fails here, not on the day it is needed
printf '%s' "$BACKUP_PASSPHRASE" |
  gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 0 \
    --symmetric --cipher-algo AES256 --output "$tmp/$name" "$tmp/dump"

# file name (elastica-YYYYMMDDT...) older than the limit?
limit=$(date -u -d "@$(($(date +%s) - keep * 86400))" +%Y%m%d)
is_old() {
  day=$(echo "$1" | sed -n 's/^elastica-\([0-9]\{8\}\)T[0-9]\{6\}Z\.dump\.gpg$/\1/p')
  [ -n "$day" ] && [ "$day" -lt "$limit" ]
}

if [ -n "${BACKUP_DIR:-}" ]; then
  mkdir -p "$BACKUP_DIR"
  mv "$tmp/$name" "$BACKUP_DIR/$name"
  for f in "$BACKUP_DIR"/elastica-*.dump.gpg; do
    if is_old "$(basename "$f")"; then rm -f "$f"; fi
  done
else
  : "${BACKUP_S3_BUCKET:?}" "${S3_ENDPOINT:?}"
  s3() { aws --endpoint-url "$S3_ENDPOINT" --region "${S3_REGION:-us-east-1}" s3 "$@"; }
  s3 cp --only-show-errors "$tmp/$name" "s3://$BACKUP_S3_BUCKET/$name"
  s3 ls "s3://$BACKUP_S3_BUCKET/" | awk '{print $4}' | while read -r f; do
    if is_old "$f"; then s3 rm --only-show-errors "s3://$BACKUP_S3_BUCKET/$f"; fi
  done
fi
echo "backup: $name done"
if [ -n "${BACKUP_PING_URL:-}" ]; then wget -q -O /dev/null "$BACKUP_PING_URL" || true; fi
