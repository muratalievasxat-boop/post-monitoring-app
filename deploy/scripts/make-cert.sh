#!/usr/bin/env bash
# Самоподписанный сертификат на 3 года, если у организации нет своего.
# Использование: deploy/scripts/make-cert.sh <имя или IP сервера> [<доп. имя> ...]
# Если ИТ выдает сертификат, положите его как deploy/certs/server.crt и server.key.
set -euo pipefail
[ $# -ge 1 ] || { echo "Укажите имя или IP сервера: $0 debiuro.local 10.0.0.15" >&2; exit 1; }
cd "$(dirname "$0")/../.."
mkdir -p deploy/certs
san=""
for n in "$@"; do
  if [[ "$n" =~ ^[0-9.]+$ ]]; then san+="IP:$n,"; else san+="DNS:$n,"; fi
done
openssl req -x509 -newkey rsa:2048 -nodes -days 1095 \
  -keyout deploy/certs/server.key -out deploy/certs/server.crt \
  -subj "/CN=$1" -addext "subjectAltName=${san%,}" 2>/dev/null
chmod 600 deploy/certs/server.key
echo "Готово: deploy/certs/server.crt (для: $*)"
