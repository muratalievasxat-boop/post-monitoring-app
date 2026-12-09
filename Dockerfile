# Единый образ: сборка фронтенда и backend, который раздает и API, и интерфейс.
# Подходит для Render и для запуска в локальной сети (docker-compose.prod.yml).
FROM node:20-alpine AS web
WORKDIR /src/frontend
COPY frontend/package.json ./
RUN npm install --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM node:20-alpine
ENV NODE_ENV=production PORT=3002
WORKDIR /app/backend
COPY backend/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY backend/src ./src
COPY backend/scripts ./scripts
COPY --from=web /src/frontend/dist /app/frontend/dist
USER node
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3002/api/health || exit 1
CMD ["node", "src/main.js"]
