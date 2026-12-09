# post-monitoring-app

Система мониторинга рекомендаций пост-мониторинга (дебюрократизация).

Запуск пилота, учетные записи и перенос в локальную сеть: [PILOT.md](PILOT.md).

## Быстрый старт

1. Получите строку подключения `DATABASE_URL` (не храните ее в репозитории).
2. Скопируйте `.env.example` в `.env`.
3. Запустите SQL из `sql/001_init.sql`, `sql/002_seed_status.sql`, `sql/003_seed_sphere.sql`.
4. Установите зависимости по пакетам.

## Структура
- `backend` — API
- `import-worker` — импорт Excel и upsert
- `frontend` — UI
- `sql` — DDL и seed
