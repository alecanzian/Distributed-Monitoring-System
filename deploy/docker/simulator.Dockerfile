# Build once, run unchanged in every environment: behaviour comes from environment variables only.
FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json .nvmrc ./
COPY packages ./packages

RUN npm install \
 && npm run build

# Data folder for the site outbox. Owned by the runtime user, so a new named volume inherits that ownership.
RUN mkdir -p /data && chown node:node /data

USER node
ENTRYPOINT ["node", "packages/simulator/dist/cli.js"]
