#!/usr/bin/env bash
# Восстановление базы из резервной копии (заменяет текущие данные).
# Использование: deploy/scripts/restore-backup.sh backups/debiuro-YYYYMMDD-HHMM.dump
set -euo pipefail
cd "$(dirname "$0")/../.."
f="${1:?укажите файл копии}"
[ -f "$f" ] || { echo "Нет файла $f" >&2; exit 1; }
read -r -p "Текущие данные будут заменены копией $f. Продолжить? (да/нет) " a
[ "$a" = "да" ] || exit 1
COMPOSE="docker compose -f docker-compose.lan.yml"
$COMPOSE stop app
$COMPOSE exec -T db pg_restore -U debiuro -d debiuro --no-owner --no-acl --clean --if-exists < "$f"
$COMPOSE start app
echo "Восстановлено из $f"
