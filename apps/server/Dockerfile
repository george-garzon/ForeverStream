# ForeverStream server: Node + ffmpeg + yt-dlp
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json tsconfig.json ./
RUN npm install --no-audit --no-fund
COPY src ./src
RUN npx tsc -p tsconfig.json

FROM node:22-alpine
RUN apk add --no-cache ffmpeg yt-dlp rclone tini
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data MEDIA_DIR=/media PORT=8080
# A font for text overlays (now playing, countdown).
RUN apk add --no-cache font-dejavu
COPY --from=build /app/dist ./dist
COPY public ./public
COPY package.json ./
RUN mkdir -p /data /media
# Runs as root so bind-mounted ./data and ./media folders are writable on any host.
# To run as an unprivileged user, chown those folders to uid 1000 and add: USER node
VOLUME ["/data", "/media"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/index.js"]
