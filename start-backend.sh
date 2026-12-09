#!/usr/bin/env bash
# Локальный запуск backend. Строка подключения и секреты берутся из .env в корне
# репозитория (файл не хранится в git, образец: .env.example).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
if [ ! -f "$ROOT/.env" ]; then
  echo "Нет файла $ROOT/.env. Скопируйте .env.example в .env и заполните значения." >&2
  exit 1
fi
set -a; . "$ROOT/.env"; set +a
cd "$ROOT/backend"
exec node src/main.js
