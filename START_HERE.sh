#!/usr/bin/env bash
set -e

echo "1) cp .env.example .env  и заполните DATABASE_URL, JWT_SECRET"
echo "2) Выполните SQL: sql/001_init.sql, sql/002_seed_status.sql, sql/003_seed_sphere.sql"
echo "3) npm run setup:all"
echo "4) ./start-backend.sh"
echo "5) cd frontend && npm run dev"
echo "Подробно: PILOT.md"
