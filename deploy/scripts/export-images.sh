#!/usr/bin/env bash
# Для сервера без интернета: на машине с интернетом и Docker собрать образы
# и сохранить их в один файл, который затем переносится на сервер.
#   deploy/scripts/export-images.sh            → debiuro-images.tar
#   на сервере: docker load -i debiuro-images.tar
set -euo pipefail
cd "$(dirname "$0")/../.."
docker build --platform linux/amd64 -t debiuro-app:latest .
docker pull --platform linux/amd64 postgres:17-alpine
docker pull --platform linux/amd64 nginx:1.27-alpine
docker save -o debiuro-images.tar debiuro-app:latest postgres:17-alpine nginx:1.27-alpine
ls -lh debiuro-images.tar
