# Перенос системы в локальную сеть

Система работает на одном сервере внутри сети организации. В интернет она
не обращается: шрифты встроены, внешних запросов нет. Доступ открыт только
из подсетей, перечисленных в `deploy/nginx/allow.conf`, и только по HTTPS.

Состав: PostgreSQL 17, приложение, nginx (HTTPS, ограничение по подсетям),
ежедневная резервная копия базы в каталог `backups/`.

## 1. Требования к серверу

* Linux x86-64 (Ubuntu 22.04/24.04, Astra Linux, РЕД ОС и подобные) с Docker 24+
  и плагином `docker compose`.
* 2 vCPU, 4 ГБ ОЗУ, 20 ГБ диска (база сейчас около 50 МБ, остальное под копии).
* Постоянный IP-адрес во внутренней сети, при желании DNS-имя (например, `debiuro.local`).
* Порты 80 и 443 открыты для рабочих мест сотрудников. Других входящих портов не нужно.
* Интернет на сервере не нужен (см. вариант Б).

## 2. Доставка на сервер

**Вариант А: у сервера есть интернет на время установки.**

```bash
git clone https://github.com/muratalievasxat-boop/post-monitoring-app.git /opt/debiuro
cd /opt/debiuro
docker compose -f docker-compose.lan.yml build
```

**Вариант Б: сервер без интернета.** На любом компьютере с интернетом и Docker:

```bash
git clone https://github.com/muratalievasxat-boop/post-monitoring-app.git && cd post-monitoring-app
deploy/scripts/export-images.sh          # создает debiuro-images.tar (~250 МБ)
```

Перенесите на сервер каталог репозитория и файл `debiuro-images.tar`
(флешка или файловый обмен по правилам ИБ), затем на сервере:

```bash
docker load -i debiuro-images.tar
```

## 3. Настройка

```bash
cd /opt/debiuro
cp .env.example .env
chmod 600 .env
```

Заполните в `.env`:

| Переменная | Значение |
|---|---|
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` |
| `JWT_SECRET` | `openssl rand -hex 32` |
| `ADMIN_EMAIL` | адрес администратора системы |
| `DATABASE_URL`, `CORS_ORIGIN`, `PORT` | не нужны, оставьте пустыми |

**Подсети.** В `deploy/nginx/allow.conf` оставьте только подсети организации,
из которых разрешена работа (узнайте у ИТ), например `allow 10.12.0.0/16;`.
Последней строкой должно остаться `deny all;`.

**Сертификат.** Если ИТ выдает сертификат организации, положите его как
`deploy/certs/server.crt` (с цепочкой) и `deploy/certs/server.key`. Иначе создайте
самоподписанный на имя и IP сервера:

```bash
deploy/scripts/make-cert.sh debiuro.local 10.12.0.15
```

С самоподписанным сертификатом браузер один раз покажет предупреждение.
Чтобы его не было, ИТ может разослать `server.crt` как доверенный через групповую политику.

## 4. Перенос данных из Neon

Строку подключения возьмите в Render → Environment → `DATABASE_URL`.
Не сохраняйте ее в файлах; команда ниже получает ее только на время выполнения.

```bash
read -rs NEON_DATABASE_URL && export NEON_DATABASE_URL   # вставить строку, Enter
deploy/scripts/migrate-from-neon.sh
unset NEON_DATABASE_URL
```

Скрипт снимает дамп в `backups/neon-<дата>.dump`, проверяет его, поднимает
локальную базу и восстанавливает данные. В конце он печатает количество записей
в основных таблицах: сверьте их с рабочей системой (реестр, пользователи, кейсы).

Если сервер без интернета, выполните перенос данных на компьютере с интернетом
(тот же скрипт снимет дамп в `backups/`), перенесите файл дампа на сервер и там:

```bash
docker compose -f docker-compose.lan.yml up -d db
docker compose -f docker-compose.lan.yml exec -T db \
  pg_restore -U debiuro -d debiuro --no-owner --no-acl --clean --if-exists < backups/neon-<дата>.dump
```

## 5. Запуск и проверка

```bash
docker compose -f docker-compose.lan.yml up -d
docker compose -f docker-compose.lan.yml ps          # все сервисы running / healthy
docker compose -f docker-compose.lan.yml logs app | grep -E "security|migration"
```

В журнале должны быть строки `активные администраторы (…)` и
`проверка опубликованных паролей: отключено 0`.

Проверка:

1. С рабочего места сотрудника откройте `https://debiuro.local` (или `https://<IP>`):
   форма входа, вход под своей учетной записью.
2. Реестр: число записей совпадает с Render. Дашборд, кейсы, «Скачать Excel» работают.
3. С адреса вне разрешенных подсетей: ответ 403.
4. Резервная копия: `docker compose -f docker-compose.lan.yml logs backup`
   показывает расписание; после 02:00 в `backups/` появляется файл `debiuro-*.dump`.

Сразу после переноса пароли пользователей прежние: база перенесена целиком.

## 6. Переключение и отключение облака

Порядок, чтобы не потерять изменения:

1. Объявите сотрудникам время переключения (15–30 минут без работы).
2. В Render нажмите **Suspend** у сервиса: облачная версия перестает принимать изменения.
3. Повторите шаг 4 с `FORCE=1 deploy/scripts/migrate-from-neon.sh`, чтобы забрать
   последние изменения, и перезапустите приложение:
   `docker compose -f docker-compose.lan.yml restart app`.
4. Разошлите сотрудникам новый адрес.
5. Через 1–2 недели стабильной работы, после согласования с ИБ:
   удалите сервис в Render и проект в Neon (Settings → Delete project).
   До удаления Neon хранит копию всех данных вне организации.

## 7. Эксплуатация

| Задача | Команда |
|---|---|
| Статус | `docker compose -f docker-compose.lan.yml ps` |
| Журнал приложения | `docker compose -f docker-compose.lan.yml logs -f app` |
| Обновление версии | `git pull && docker compose -f docker-compose.lan.yml up -d --build` (без интернета: новый `debiuro-images.tar`, `docker load`, `up -d`) |
| Восстановление из копии | `deploy/scripts/restore-backup.sh backups/debiuro-<дата>.dump` |
| Сброс пароля администратора | задать `ADMIN_RESET_CODE` в `.env`, `up -d app`, временный пароль в журнале, затем удалить переменную |

Копии в `backups/` лежат на том же сервере. Настройте их копирование на
другой носитель или сетевое хранилище средствами ИТ (например, ежедневный `rsync`).
