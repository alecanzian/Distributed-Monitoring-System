# Build once, run unchanged in every environment: behaviour comes from environment variables only.
FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json .nvmrc ./
COPY packages ./packages

RUN npm install \
 && npm run build

USER node
ENTRYPOINT ["node", "packages/simulator/dist/cli.js"]
