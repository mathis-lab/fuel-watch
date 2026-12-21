# Image portfolio-agent : agent conversationnel de la home (Node, SDK Anthropic, clients MCP).
# Contexte = racine du repo (workspaces npm, un seul package-lock.json) :
#   docker build -f systems/agent/app/Dockerfile -t portfolio-agent .

# 1) Build (tsc), versions du package-lock
FROM node:24.22.1-alpine AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY systems/home/app/api/package.json systems/home/app/api/
COPY systems/home/app/web/package.json systems/home/app/web/
COPY systems/mcp-fuel/app/package.json systems/mcp-fuel/app/
COPY systems/agent/app/package.json systems/agent/app/
RUN npm ci --no-audit --no-fund -w systems/agent/app
COPY systems/agent/app/ systems/agent/app/
RUN npm run build -w systems/agent/app

# 2) Dépendances de production seulement
FROM node:24.22.1-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY systems/home/app/api/package.json systems/home/app/api/
COPY systems/home/app/web/package.json systems/home/app/web/
COPY systems/mcp-fuel/app/package.json systems/mcp-fuel/app/
COPY systems/agent/app/package.json systems/agent/app/
RUN npm ci --omit=dev --no-audit --no-fund -w systems/agent/app

# 3) Runtime : utilisateur non root, rien d'écrit sur le disque (rootfs en lecture seule)
FROM node:24.22.1-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8000
COPY --from=deps /app/node_modules node_modules
COPY --from=build /src/systems/agent/app/package.json agent/
COPY --from=build /src/systems/agent/app/dist agent/dist
USER 10001:10001
EXPOSE 8000
CMD ["node", "agent/dist/server.js"]
