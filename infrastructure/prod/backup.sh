#!/bin/sh
# Daily Postgres backup. Cron example: 0 2 * * * /opt/wholesaleos/infrastructure/prod/backup.sh
# Copy the files off this server too (object storage / another machine): a backup on the same disk is not a backup.
set -eu
DIR="${BACKUP_DIR:-/var/backups/wholesaleos}"
KEEP_DAYS="${KEEP_DAYS:-30}"  # a month of dailies; adjust to how far back you may need to recover
mkdir -p "$DIR"
cd "$(dirname "$0")"
OUT="$DIR/wholesaleos-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
docker compose exec -T postgres pg_dump -U wholesaleos --no-owner wholesaleos | gzip > "$OUT"
# An empty or tiny dump means pg_dump failed; refuse to keep it
[ "$(wc -c < "$OUT")" -gt 1024 ] || { rm -f "$OUT"; echo "backup failed" >&2; exit 1; }
find "$DIR" -name 'wholesaleos-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "ok $OUT"
