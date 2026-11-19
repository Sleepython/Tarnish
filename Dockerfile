FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/package.json
COPY server/package.json server/package.json
RUN npm ci --registry=https://registry.npmmirror.com
COPY client/ client/
COPY server/tsconfig.json server/tsconfig.json
COPY server/src/ server/src/
RUN npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=8787
COPY package.json package-lock.json ./
COPY client/package.json client/package.json
COPY server/package.json server/package.json
RUN npm ci --omit=dev --registry=https://registry.npmmirror.com && npm cache clean --force
COPY --from=build /app/client/dist/ client/dist/
COPY --from=build /app/server/dist/ server/dist/
COPY server/start.mjs server/start.mjs
COPY server/data/corpus.json server/data/demo-cache.json server/data/vault-cache.json server/data/vault-archive.json server/data/
COPY server/data/opencc/ server/data/opencc/
RUN chown -R node:node /app/server/data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npm", "start"]
