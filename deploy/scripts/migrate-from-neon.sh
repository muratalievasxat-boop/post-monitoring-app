#!/usr/bin/env bash
# Перенос данных из Neon в локальную базу.
# Использование: NEON_DATABASE_URL='postgresql://...' deploy/scripts/migrate-from-neon.sh
# Строку подключения берите в Render (Environment → DATABASE_URL) и не сохраняйте в файлах.
# Шаги: дамп Neon → проверка → восстановление в пустую локальную базу.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${NEON_DATABASE_URL:?задайте NEON_DATABASE_URL}"
COMPOSE="docker compose -f docker-compose.lan.yml"
mkdir -p backups
f="backups/neon-$(date +%Y%m%d-%H%M).dump"

echo "1/4 Дамп из Neon → $f"
docker run --rm -e PGURL="$NEON_DATABASE_URL" -v "$PWD/backups:/backups" postgres:17-alpine \
  sh -c "pg_dump \"\$PGURL\" -Fc --no-owner --no-acl -f /backups/$(basename "$f")"

echo "2/4 Проверка дампа"
docker run --rm -v "$PWD/backups:/backups" postgres:17-alpine pg_restore -l "/backups/$(basename "$f")" | grep -c "TABLE DATA" | xargs echo "  таблиц с данными:"

echo "3/4 Запуск локальной базы"
$COMPOSE up -d db
until $COMPOSE exec -T db pg_isready -U debiuro -d debiuro >/dev/null 2>&1; do sleep 2; done
n=$($COMPOSE exec -T db psql -U debiuro -d debiuro -tAc "select count(*) from information_schema.tables where table_schema='public'")
if [ "$n" != "0" ] && [ "${FORCE:-}" != "1" ]; then
  echo "Локальная база не пустая ($n таблиц). Остановлено. Для перезаписи: FORCE=1 $0" >&2; exit 1
fi

echo "4/4 Восстановление"
$COMPOSE stop app >/dev/null 2>&1 || true
$COMPOSE exec -T db pg_restore -U debiuro -d debiuro --no-owner --no-acl --clean --if-exists < "$f"
for t in recommendations users cases status_history; do
  c=$($COMPOSE exec -T db psql -U debiuro -d debiuro -tAc "select count(*) from $t" 2>/dev/null || echo "нет")
  echo "  $t: $c"
done
$COMPOSE start app >/dev/null 2>&1 || true
echo "Готово. Сверьте количество записей с рабочей системой."
