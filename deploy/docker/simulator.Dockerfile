# Build once, run unchanged in every environment: behaviour comes from environment variables only.
FROM node:22-alpine

WORKDIR /app
RUN corepack enable

COPY pnpm-workspace.yaml package.json tsconfig.base.json .nvmrc ./
COPY packages ./packages

RUN pnpm install --no-frozen-lockfile \
 && pnpm -r build

USER node
ENTRYPOINT ["node", "packages/simulator/dist/cli.js"]
