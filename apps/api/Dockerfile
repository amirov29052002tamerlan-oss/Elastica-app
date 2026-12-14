# Build from the repo root: docker build -f apps/api/Dockerfile .
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter @elastica/api...
RUN pnpm --filter @elastica/shared build \
 && pnpm --filter @elastica/api db:generate \
 && pnpm --filter @elastica/api build
RUN pnpm deploy --legacy --filter @elastica/api --prod /out \
 && cp -R apps/api/dist apps/api/prisma apps/api/prisma.config.ts /out/

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out .
USER node
EXPOSE 3000
# Apply pending migrations, then start. The seed is never run here.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && node dist/main.js"]
