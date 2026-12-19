FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY package*.json tsconfig.json ./
COPY packages/ packages/
COPY scripts/ scripts/
COPY apps/playground/ apps/playground/
RUN npm ci --no-fund --no-audit && npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0
COPY --from=builder /app/node_modules/ node_modules/
COPY --from=builder /app/apps/playground/dist/ dist/
COPY apps/playground/package.json ./
USER node
EXPOSE 8080
CMD ["node","dist/server.js"]
