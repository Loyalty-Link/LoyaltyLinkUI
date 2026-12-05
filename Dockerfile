FROM node:24.11.1-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
RUN npm ci --no-audit --no-fund

FROM dependencies AS chain
COPY hardhat.config.js ./
COPY contracts contracts
COPY scripts scripts
RUN npm run build:contract
ENV LOYALTY_CHAIN_HOST=0.0.0.0
ENV LOYALTY_CONFIG_FILE=/runtime/loyalty.json
CMD ["node", "scripts/start-chain.mjs"]

FROM dependencies AS web-build
COPY frontend frontend
RUN npm run build:web

FROM nginx:1.28.0-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/frontend/dist /usr/share/nginx/html
