# Distributed-Monitoring-System

A distributed monitoring system that offers a whole system view of the infrastructure and its health status.

## Repository layout

```
packages/
  contracts/   Versioned wire formats (Sample, Batch) with Zod validation
  simulator/   Fake fleet generator, used for development, demos and tests
deploy/
  docker/      Container images (one per service, same image in every environment)
  compose/     Local environment: NATS and simulated sites
```

More components (agent, aggregator, collector, UI) will be added step by step.

## Requirements

- Node.js 22 (see `.nvmrc`)
- pnpm 10 (`corepack enable` activates the version pinned in `package.json`)
- Docker, for the local environment

## Development

```sh
pnpm install
pnpm build
pnpm test
```

Generate a sample run without any machines:

```sh
SIM_MACHINES=5 SIM_TICKS=2 node packages/simulator/dist/cli.js
```

## Local environment

```sh
docker compose -f deploy/compose/docker-compose.yml up --build
```

Settings for every service come from environment variables, validated at startup, so the same image runs locally and in production with different values.
