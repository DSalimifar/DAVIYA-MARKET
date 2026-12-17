FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages/accounting packages/accounting
RUN pnpm install --no-frozen-lockfile
COPY apps/api apps/api
RUN pnpm --filter @daviya/api db:generate && pnpm --filter @daviya/api build
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable
COPY --from=build /app /app
EXPOSE 3000
CMD ["sh","-c","cd apps/api && pnpm db:migrate && node dist/main.js"]
