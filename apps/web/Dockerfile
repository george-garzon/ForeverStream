# ForeverStream website (Next.js standalone). Build from the repository root:
#   docker build -f apps/web/Dockerfile -t foreverstream-web .
FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY apps/extension/package.json apps/extension/
RUN npm ci --no-audit --no-fund
COPY apps/web apps/web
RUN npm run build -w @foreverstream/web

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
# Website accounts live here. No volume is declared: mount one at /data if they must survive deploys.
ENV DATA_DIR=/data
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
