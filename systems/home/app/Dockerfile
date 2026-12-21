# Image portfolio-home : front Vite (React + shadcn/ui) + API Node GraphQL, un seul process.
# Contexte = racine du repo (workspaces npm, un seul package-lock.json) :
#   docker build -f systems/home/app/Dockerfile -t portfolio-home .

# 1) Build du front (web/dist) et de l'API (api/dist), versions du package-lock
FROM node:24.22.1-alpine AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY systems/home/app/api/package.json systems/home/app/api/
COPY systems/home/app/web/package.json systems/home/app/web/
COPY systems/mcp-fuel/app/package.json systems/mcp-fuel/app/
COPY systems/agent/app/package.json systems/agent/app/
RUN npm ci --no-audit --no-fund
COPY systems/home/app/ systems/home/app/
RUN npm run build -w systems/home/app/api -w systems/home/app/web

# 2) Dépendances de production de l'API seulement
FROM node:24.22.1-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY systems/home/app/api/package.json systems/home/app/api/
COPY systems/home/app/web/package.json systems/home/app/web/
COPY systems/mcp-fuel/app/package.json systems/mcp-fuel/app/
COPY systems/agent/app/package.json systems/agent/app/
RUN npm ci --omit=dev --no-audit --no-fund -w systems/home/app/api

# 3) Runtime : utilisateur non root, rien d'écrit sur le disque (rootfs en lecture seule)
FROM node:24.22.1-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=4000 STATIC_DIR=/app/web
COPY --from=deps /app/node_modules node_modules
COPY --from=build /src/systems/home/app/api/package.json /src/systems/home/app/api/schema.graphql api/
COPY --from=build /src/systems/home/app/api/dist api/dist
COPY --from=build /src/systems/home/app/web/dist web
USER 10001:10001
EXPOSE 4000
CMD ["node", "api/dist/server.js"]
