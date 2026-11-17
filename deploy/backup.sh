#!/bin/sh
# Backup for the docker compose setup, from cron or by hand — the same backup the site takes every
# day at BACKUP_HOUR: the database (pg_dump) and the uploaded files, checked by restoring them into a
# throwaway database. Kept in the "backups" volume (BACKUP_KEEP newest).
#   Cron example (03:15 every night):  15 3 * * *  cd /opt/28-maktab && sh deploy/backup.sh
#   Copy off the server (example):      sh deploy/backup.sh --copy-to /mnt/usb/28-maktab
#   List / restore test / restore:      docker compose exec site node packages/core/dist/scripts/backup.js --list
#                                       docker compose exec site node packages/core/dist/scripts/backup.js --test [STAMP]
#                                       docker compose exec site node packages/core/dist/scripts/backup.js --restore STAMP --into maktab28_restored
# A restore never overwrites the live database: it creates a NEW one; then set DATABASE_URL to it.
set -eu
cd "$(dirname "$0")/.."
docker compose exec -T site node packages/core/dist/scripts/backup.js
if [ "${1:-}" = "--copy-to" ] && [ -n "${2:-}" ]; then
  mkdir -p "$2"
  # The newest backup's files (database dump, files archive, manifest) out of the volume.
  stamp="$(docker compose exec -T site sh -c 'ls data/backups | grep -E "^maktab28-[0-9]{8}-[0-9]{6}\.dump$" | sort | tail -1' | sed 's/^maktab28-//; s/\.dump$//' | tr -d '\r')"
  for f in "maktab28-$stamp.dump" "maktab28-$stamp.files.tgz" "maktab28-$stamp.json"; do
    docker compose exec -T site sh -c "test -f data/backups/$f && cat data/backups/$f" > "$2/$f" || rm -f "$2/$f"
  done
  echo "Copied backup $stamp to $2"
fi
