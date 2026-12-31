#!/bin/sh
# Proves that a copy restores: dumps DATABASE_URL, restores into a new database on the same server
# and compares every table. Run by CI on the seeded database.
#   DATABASE_URL=... infra/backup/test.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
target="elastica_restore_$$"
base="${DATABASE_URL%%\?*}"
export DATABASE_URL="$base" BACKUP_PASSPHRASE=test-passphrase BACKUP_DIR="$work"
export RESTORE_DATABASE_URL="${base%/*}/$target"
trap 'psql "$base" -Xqc "DROP DATABASE IF EXISTS $target" ; rm -rf "$work"' EXIT
fail() { echo "FAIL: $1" >&2; exit 1; }

# every table: number of rows and a checksum of the contents
snapshot() {
  psql "$1" -XAtc "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1" |
    while read -r t; do
      psql "$1" -XAtc "SELECT '$t', count(*), md5(coalesce(string_agg(x::text, '|' ORDER BY x::text COLLATE \"C\"), '')) FROM \"$t\" x"
    done
}

: >"$work/elastica-20200101T000000Z.dump.gpg" # an old copy that must go
sh "$here/backup.sh"
[ ! -e "$work/elastica-20200101T000000Z.dump.gpg" ] || fail "old copy was not deleted"
[ "$(sh "$here/restore.sh" list | wc -l)" -eq 1 ] || fail "expected one copy"
if grep -qa PGDMP "$work"/*.gpg; then fail "the copy is not encrypted"; fi

psql "$base" -Xqc "CREATE DATABASE $target"
if BACKUP_PASSPHRASE=wrong sh "$here/restore.sh" latest 2>/dev/null; then fail "wrong passphrase"; fi
sh "$here/restore.sh" latest

snapshot "$base" >"$work/a"
snapshot "$RESTORE_DATABASE_URL" >"$work/b"
[ "$(wc -l <"$work/a")" -gt 20 ] || fail "the source database looks empty"
cmp "$work/a" "$work/b" || fail "the restored data differs"
if sh "$here/restore.sh" latest 2>/dev/null; then fail "restored over existing data"; fi
echo "OK: $(wc -l <"$work/a") tables are equal"
