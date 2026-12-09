#!/bin/sh
# Ежедневная резервная копия базы в ./backups (формат pg_dump -Fc).
# Копия снимается один раз в сутки, как только наступил час BACKUP_HOUR (UTC);
# если контейнер был остановлен в это время, копия снимается при следующем запуске.
# Хранятся копии за KEEP_DAYS дней.
set -eu
DIR=${BACKUP_DIR:-/backups}
mkdir -p "$DIR"
echo "backup: ежедневно после ${BACKUP_HOUR}:00 UTC, хранение ${KEEP_DAYS} дней"
while true; do
  today=$(date -u +%Y%m%d)
  hour=$(date -u +%H | sed 's/^0//')
  if [ "${hour:-0}" -ge "${BACKUP_HOUR}" ] && ! ls "$DIR"/debiuro-"$today"-*.dump >/dev/null 2>&1; then
    f="$DIR/debiuro-$today-$(date -u +%H%M).dump"
    if pg_dump -Fc -f "$f.tmp"; then mv "$f.tmp" "$f"; echo "backup: $f"; else rm -f "$f.tmp"; echo "backup: ОШИБКА" >&2; fi
    find "$DIR" -name 'debiuro-*.dump' -mtime +"${KEEP_DAYS}" -delete
  fi
  sleep 300
done
