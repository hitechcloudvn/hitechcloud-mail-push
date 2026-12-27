# SPDX-License-Identifier: AGPL-3.0-or-later
# HiTechCloud Mail push, self-hosted. Build from the repository root:
#   docker build -f selfhost/Dockerfile -t hitechcloud-mail-push .
FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY api ./api
COPY src ./src
COPY selfhost ./selfhost
RUN pnpm build && pnpm prune --prod

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
CMD ["node", "dist/selfhost/server.js"]
