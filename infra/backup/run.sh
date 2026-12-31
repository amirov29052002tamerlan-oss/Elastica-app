#!/bin/sh
# Runs backup.sh once a day at BACKUP_AT (local time of the container, TZ).
set -u
at="${BACKUP_AT:-04:00}"
echo "backup: every day at $at"
done_on=""
while true; do
  today=$(date +%F)
  if [ "$(date +%H:%M)" = "$at" ] && [ "$done_on" != "$today" ]; then
    done_on="$today"
    backup.sh || echo "backup: FAILED" >&2
  fi
  sleep 20
done
