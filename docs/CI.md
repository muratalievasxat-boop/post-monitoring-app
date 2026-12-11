# Проверка изменений (CI) и защита ветки main

## Что проверяется

Файл `.github/workflows/ci.yml` запускается на каждый PR, на каждое слияние в `main`
и вручную (Actions → CI → Run workflow). Все шаги идут на чистом клоне репозитория,
поэтому файл, который есть только на диске автора, ломает проверку, а не рабочий сервер.
Так в PR 25 файл из папки `data/` (исключена в `.gitignore`) не попал в git, и сборка на Render упала.

Проверка «Сборка и тесты»:

1. `npm ci` по `package-lock.json` (версии зависимостей те же, что у автора).
2. `tsc -b` во `frontend`: ошибки типов.
3. `vite build` во `frontend`: та же сборка, что на Render.
4. `node --test` в `backend`: модульные тесты.
5. Пробный запуск сервера на пустой базе PostgreSQL в демо-режиме: сервер стартует,
   отвечает на `/api/health`, отдает главную страницу, API без входа отвечает 401.
   Шаг ловит пропавшие файлы и ошибки импорта в бэкенде. Рабочая база не используется.

Проверка «Проверка секретов»: `gitleaks` по новым коммитам PR и по текущим файлам.
Настройки в `.gitleaks.toml`: стандартные правила плюс строки подключения к базе с паролем.

Если проверка красная: откройте PR → вкладка Checks → упавший шаг, там журнал.
Повторить то же локально:

```bash
git clone <репозиторий> /tmp/check && cd /tmp/check && git checkout <ветка>
npm ci && (cd frontend && npx tsc -b && npx vite build) && (cd backend && node --test 'src/**/*.test.js')
```

## Защита ветки main (настраивает владелец репозитория)

Включена 11.12.2026: ruleset `main` (Active), обязательные проверки «Сборка и тесты» и «Проверка секретов».

Делается один раз, после того как CI хотя бы раз прошел (иначе GitHub не предложит имена проверок).

1. GitHub → репозиторий → **Settings** → **Rules** → **Rulesets** → **New ruleset** → **New branch ruleset**.
2. **Ruleset name**: `main`. **Enforcement status**: `Active`.
3. **Target branches** → **Add target** → **Include default branch**.
4. Отметить правила:
   - **Restrict deletions** и **Block force pushes** (обычно уже отмечены);
   - **Require a pull request before merging**, Required approvals = 0
     (одобрение не нужно: сливает сам владелец);
   - **Require status checks to pass** → **Add checks** → `Сборка и тесты` и `Проверка секретов`.
5. **Create**.

После этого кнопка Merge в PR неактивна, пока проверки не зеленые, а прямой push в `main` отклоняется.
Bypass list оставить пустым. В экстренном случае правило можно временно выключить
(Enforcement status → Disabled) и включить обратно.
