#!/bin/sh
# Restores a copy into an EMPTY database (docs/release.md, «Восстановление»).
#   restore.sh list             copies in the storage
#   restore.sh <name|latest>    restore into RESTORE_DATABASE_URL
# Refuses a database that already has tables: nothing is ever overwritten.
set -eu
: "${BACKUP_PASSPHRASE:?}"
s3() { aws --endpoint-url "${S3_ENDPOINT:?}" --region "${S3_REGION:-us-east-1}" s3 "$@"; }
list() {
  if [ -n "${BACKUP_DIR:-}" ]; then
    find "$BACKUP_DIR" -name 'elastica-*.dump.gpg' -exec basename {} \;
  else
    s3 ls "s3://${BACKUP_S3_BUCKET:?}/" | awk '{print $4}' | grep '^elastica-.*\.dump\.gpg$'
  fi | sort
}

what="${1:?usage: restore.sh list | latest | <name>}"
if [ "$what" = list ]; then
  list
  exit 0
fi
: "${RESTORE_DATABASE_URL:?an empty database to restore into}"
if [ "$what" = latest ]; then what=$(list | tail -n 1); fi
[ -n "$what" ] || { echo "restore: no copies found" >&2; exit 1; }

tables=$(psql "$RESTORE_DATABASE_URL" -XAtc \
  "SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')")
if [ "$tables" != 0 ]; then
  echo "restore: the target database is not empty ($tables tables), stopped" >&2
  exit 1
fi

umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GNUPGHOME="$tmp/gnupg"
mkdir -p "$GNUPGHOME"
if [ -n "${BACKUP_DIR:-}" ]; then
  cp "$BACKUP_DIR/$what" "$tmp/enc"
else
  s3 cp --only-show-errors "s3://$BACKUP_S3_BUCKET/$what" "$tmp/enc"
fi
printf '%s' "$BACKUP_PASSPHRASE" |
  gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 0 \
    --decrypt --output "$tmp/dump" "$tmp/enc"
pg_restore --no-owner --no-privileges --exit-on-error --single-transaction \
  --dbname="$RESTORE_DATABASE_URL" "$tmp/dump"
echo "restore: $what restored"
