# Distributed-Monitoring-System

[![CI](https://github.com/alecanzian/Distributed-Monitoring-System/actions/workflows/ci.yml/badge.svg)](https://github.com/alecanzian/Distributed-Monitoring-System/actions/workflows/ci.yml)

A distributed monitoring system that gives a whole-system view of infrastructure health. Each site collects metrics from its machines and sends summaries over an unreliable link to a central collector. The central side stores them per tenant, serves a tenant-isolated query API and a web UI, streams live updates, and fires alerts from rules that operators define.

Status: the local environment runs end to end (collection, storage, history, latest values, live stream, alerts). Production deployment is not built yet. See the open items at the end.

## Repository layout

```
packages/
  contracts/   Versioned wire formats (Sample, Batch, WindowSummary, SummaryBatch) with Zod validation
  simulator/   Fake fleet generator. Stands in for a site's machines in development and tests
  aggregator/  Site side: summarises samples per machine, metric and window, keeps them in a
               disk outbox until NATS confirms them, then publishes
  collector/   Central side: consumes summaries from NATS JetStream, stores them, fires alerts
  alerting/    Alert rules, rule evaluation over window means, and the alert store query
  query/       Central side: HTTP query API (history, machine drill-down, live stream, alerts,
               metrics, rules), with bearer-token authentication and role checks
  ui/          React + Vite web UI: history chart, latest values, live view, alerts
deploy/
  compose/     Local environment (Docker Compose): TimescaleDB, NATS, Toxiproxy, collector,
               query API, simulated sites
  docker/      The one container image every service runs from (simulator.Dockerfile)
  migrations/  TimescaleDB schema, applied in numeric order (001 to 005)
  fault/       Outage test: cuts the link to a site and checks that nothing is lost or duplicated
```

## Requirements

- Node.js 22 (the version is pinned in `.nvmrc`)
- npm 10, which ships with Node 22. This project uses npm workspaces only, not pnpm
- Docker with the Compose plugin, for the local environment

## Development

Install the workspaces once from the repository root:

```sh
npm install
```

Build and test every package, in dependency order:

```sh
npm run build
npm test
```

Measure line coverage of the TypeScript packages. The run fails below 80 %:

```sh
npm run coverage
```

Type-check every package without emitting files:

```sh
npm run typecheck
```

The UI is built and tested by the same scripts. To run it against a local query API, see the local environment below.

## Local environment

The local environment runs the whole system on one machine. In short:

```sh
# 1. Start the infrastructure and services
docker compose -f deploy/compose/docker-compose.yml up -d --build

# 2. Apply the database migrations, in order
for f in deploy/migrations/*.sql; do
  docker compose -f deploy/compose/docker-compose.yml exec -T central-timescaledb \
    psql -U monitor -d monitor < "$f"
done

# 3. Run one simulated site. It produces 3000 samples and exits
docker compose -f deploy/compose/docker-compose.yml up --build site-1

# 4. Create a dev token (operator or manager) and start the UI
node packages/query/dist/dev-token-cli.js --tenant tenant-a --role operator
npm run dev -w @monitor/ui
```

Then open the address Vite prints (normally `http://localhost:5173`) and paste the token.

The query API is also available directly at `http://localhost:8080`. Its health check is `GET /healthz`.

### Roles

Tokens carry a tenant and a role:

- **operator** can read everything and also acknowledge alerts and create alert rules.
- **manager** can read alerts, metrics and history, but cannot write.
- A token with no role is refused.

The server enforces these rules. The UI shows a readable message when the server refuses an action.

### Cleanup

Stop the services and keep the data:

```sh
docker compose -f deploy/compose/docker-compose.yml down
```

Stop the services and delete the database and outbox volumes (this deletes all stored data):

```sh
docker compose -f deploy/compose/docker-compose.yml down -v
```

Containers that belong to other projects are not touched by these commands.

## Configuration

Every service reads its settings from environment variables. A missing or invalid setting stops the process at startup with a message that names the setting. Nothing is hard-coded to a host, and no secret is stored in the image.

| Service | Variable | Purpose | Default |
| --- | --- | --- | --- |
| query API | `DATABASE_URL` | PostgreSQL connection string | required |
| query API | `JWT_ISSUER` | Expected token issuer | required |
| query API | `JWT_AUDIENCE` | Expected token audience | required |
| query API | `JWT_JWKS_URL` | Key set URL for verifying tokens (production) | one of the two key settings |
| query API | `JWT_PUBLIC_KEY_FILE` | PEM public key file (local development) | one of the two key settings |
| query API | `QUERY_PORT` | HTTP port | `8080` |
| collector | `DATABASE_URL` | PostgreSQL connection string | required |
| collector | `NATS_URL` | NATS server URL | required |
| collector | `COLLECTOR_NAME` | Durable consumer name | `collector` |
| aggregator (site) | `OUTBOX_PATH` | SQLite file holding unconfirmed summaries | `outbox.db` |
| simulator (site) | `SIM_TENANT_ID` | Tenant the site belongs to | `tenant-a` |
| simulator (site) | `SIM_SITE_ID` | Site name, used in subjects and machine ids | `site-1` |
| simulator (site) | `SIM_MACHINES` | Machines to simulate (1 to 200) | `10` |
| simulator (site) | `SIM_METRICS` | Metrics per machine (1 to 500) | `50` |
| simulator (site) | `SIM_INTERVAL_MS` | Time between ticks, in milliseconds (minimum 100) | `10000` |
| simulator (site) | `SIM_TICKS` | Ticks to run before exiting | `6` |
| simulator (site) | `SIM_SEED` | Random seed, so runs are repeatable | `42` |

The local Compose file sets these for each service. Its database password (`monitor-dev`) and the dev token key pair in `deploy/dev/keys` are for local development only. Production must supply its own credentials from a secret manager, and its query API must verify tokens against the identity provider's key set (`JWT_JWKS_URL`).

## Design notes

- **One image, every environment.** Each service runs from the same container image, and only its entrypoint and environment differ.
- **Tenant isolation.** Every query is built with the tenant taken from the verified token, never from the request. An integration test against the real database checks that one tenant cannot read another tenant's rows.
- **Delivery without loss or duplication.** A site keeps each summary in its outbox until NATS confirms it. The collector acknowledges a message only after the row is stored, and writes are idempotent, so a retried message never creates a second row. The outage test checks this by cutting the link and confirming that exactly 500 summaries are stored.
- **Retention.** Raw samples and window summaries are kept for six hours.

## Status and open items

Done and verified locally:

- Collection from a simulated site through NATS JetStream into TimescaleDB, with an outage test
- Tenant-scoped history, machine drill-down, and a live stream
- Alert rules, evaluation on each batch, and acknowledgement with the operator's identity
- The UI: history chart with hover readings, latest values with bars, live status, Alerts tab with the rule form

Not done yet:

- Production deployment and its configuration, including a site leaf node per site
- A live view across all machines (the live view currently follows one machine)
- Rule management in the UI (listing, editing, deleting rules)
- Role-aware controls in the UI (the UI shows the server's refusal instead of hiding the button)
- A browser check of the alert actions with operator and manager tokens

## Licence

See `LICENSE`.
