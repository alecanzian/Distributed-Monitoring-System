# Local deployment runbook

This file lists every command to run the Distributed Monitoring System on your machine, from zero, with the output you should see. It also explains each part of the system, how to use every screen, and how to remove containers, volumes and images safely.

Run every command from the project folder:
`/run/media/juggernaut/SharedData1/DEVZONE/PROJECTS/Distributed-Monitoring-System`

Compose file used throughout: `deploy/compose/docker-compose.yml` (shortened below as `COMPOSE`).

```sh
COMPOSE="docker compose -f deploy/compose/docker-compose.yml"
```

Outputs below are examples. Timestamps, counts and random values differ, but the structure and the success markers should match.

---

## 1. Prerequisites

- Node.js 22 or newer (`node -v` prints `v22.x` or higher).
- npm (`npm -v`).
- Docker with the Compose plugin (`docker compose version`).
- Git on the `feat/ui-polish` branch (or a later one), with a clean working tree.

Check the code:

```sh
git status
git log --oneline -1
```

Expected:

```
On branch feat/ui-polish
nothing to commit, working tree clean
```

The commit hash differs. What matters is a clean tree.

---

## 2. Install and build the code

```sh
npm install
npm run build
npm test
```

`npm install` ends with a summary such as `found 0 vulnerabilities`.

`npm run build` compiles seven packages in order (contracts, alerting, aggregator, collector, query, ui, simulator). The UI build ends with:

```
@monitor/ui@0.1.0 build
vite v8.x building client environment for production...
✓ built in ...
```

`npm test` runs every package. Each one ends with a summary. Expected counts with the database and NATS not running:

| Package | Pass | Skipped |
|---|---|---|
| contracts | 18 | 0 |
| alerting | 20 | 0 |
| aggregator | 32 | 1 (NATS) |
| collector | 24 | 2 (NATS) |
| query | 123 | 3 (database) |
| ui | 80 | 0 |
| simulator | 9 | 0 |

Every package shows `fail 0`.

The database and NATS tests run only when the services are up and the environment variables are set:

```sh
DATABASE_URL=postgresql://monitor:monitor-dev@localhost:5432/monitor \
NATS_URL=nats://localhost:4222 npm test
```

---

## 3. Coverage (optional)

```sh
npm run coverage
```

It runs the build, then the tests with coverage, and ends with a table. The last line should be:

```
ℹ all files            |  91.87 |  95.05 |  90.10 |
```

The numbers shift a little as code changes; the last measured value was 91.87% line coverage, measured before the alerts UI and the `/metrics` route. The run fails if line coverage drops below 80%.

---

## 4. Start from zero

### 4.1 Stop and delete any previous local stack

```sh
$COMPOSE down -v
```

Expected: a list of `Removed` lines for containers and volumes. A warning `Network ... Resource is still in use` is harmless when unrelated containers are attached to the network.

`-v` deletes the local database and NATS data. Leave it out to keep the data. Section 12 explains each level of cleanup.

### 4.2 Build and start every service

```sh
$COMPOSE up -d --build
$COMPOSE ps
```

The build takes about 40 seconds on the first run. It ends with `✔ Container ... Started` lines.

`ps` should show these services `Up`:

| Service | Container | Ports | Notes |
|---|---|---|---|
| central-timescaledb | monitor-local-central-timescaledb-1 | 5432 | `Up ... (healthy)` |
| central-nats | monitor-local-central-nats-1 | 4222, 8222 | |
| collector | monitor-local-collector-1 | | consumes from NATS |
| query-api | monitor-local-query-api-1 | 8080 | |
| toxiproxy | monitor-local-toxiproxy-1 | 8474 | used by the outage test |

The `site-1` and `site-fault` services run once and exit, so they don't appear in `ps` until you run them.

Wait until TimescaleDB shows `(healthy)` before the next step.

### 4.3 Apply the database migrations

The database starts empty. Run the five migrations in order:

```sh
for f in deploy/migrations/*.sql; do
  echo "== $f"
  $COMPOSE exec -T central-timescaledb psql -U monitor -d monitor < "$f"
done
```

Expected output, one block per file:

```
== deploy/migrations/001_create_samples.sql
CREATE TABLE
  create_hypertable
----------------------
 (1,public,samples,t)
(1 row)

== deploy/migrations/002_samples_retention.sql
 add_retention_policy
----------------------
                 1000
(1 row)

== deploy/migrations/003_create_summaries.sql
CREATE TABLE
   create_hypertable
------------------------
 (2,public,summaries,t)
(1 row)

== deploy/migrations/004_summaries_retention.sql
 add_retention_policy
----------------------
                 1001
(1 row)

== deploy/migrations/005_create_alerts.sql
CREATE TABLE
CREATE INDEX
CREATE TABLE
CREATE INDEX
```

Retention policies drop data older than 6 hours from `samples` and `summaries`.

Check the policies:

```sh
$COMPOSE exec central-timescaledb psql -U monitor -d monitor \
  -c "SELECT hypertable_name, config FROM timescaledb_information.jobs WHERE proc_name = 'policy_retention';"
```

Expected: two rows, `samples` and `summaries`, each with `"drop_after": "06:00:00"`.

### 4.4 Check the query API

```sh
curl http://localhost:8080/healthz
```

Expected:

```
{"status":"ok"}
```

---

## 5. Generate data

Run the simulated site once:

```sh
$COMPOSE up --build site-1
```

Expected, ending with the site exiting cleanly:

```
site-1-1  | simulator: site=site-1 batches=6 samples=3000
site-1-1  | site-runner: site=site-1 samples=3000 queued=1
site-1-1  | site-runner: all queued data confirmed
site-1-1 exited with code 0
```

The `ExperimentalWarning: SQLite` line is expected and harmless. It comes from the site's disk outbox.

Wait about ten seconds, then count the stored summaries:

```sh
$COMPOSE exec central-timescaledb psql -U monitor -d monitor \
  -c "SELECT count(*) FROM summaries;"
```

Expected: `1000` (50 metrics × 2 one-minute windows × 10 machines). Run the site again and the count grows.

To see what the collector does:

```sh
$COMPOSE logs collector | tail -30
```

Expected: a `collector: consuming from nats://central-nats:4222` line, and no error lines.

---

## 6. Sign in: create a dev token

Tokens are signed with a key pair kept in `deploy/dev/keys`. The key is created the first time you ask for a token. Tokens are not stored anywhere: if you lose one, create another with the same command.

```sh
node packages/query/dist/dev-token-cli.js --tenant tenant-a --role operator
```

Expected: one long line of text that starts with `eyJ`. It's a JWT valid for 8 hours.

Roles:
- `operator`: can read and change things (acknowledge alerts, create rules).
- `manager`: can only read (history, latest values, live, alerts, metric list).

Save the token for the commands below:

```sh
TOKEN=$(node packages/query/dist/dev-token-cli.js --tenant tenant-a --role operator)
```

---

## 7. Use the API directly

Set a time window of the last hour, in milliseconds:

```sh
FROM=$(( ($(date +%s) - 3600) * 1000 ))
TO=$(( $(date +%s) * 1000 ))
```

### History of one machine

```sh
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8080/history?machine=site-1-m001&from=$FROM&to=$TO"
```

Expected: `{"rows":[ ... ]}` with one row per metric and window. Each row holds `metric`, `window_start`, `mean`, `min`, `max`, `sample_count`, `bad_count`.

### Latest values (drill-down)

```sh
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8080/machine?machine=site-1-m001&from=$FROM&to=$TO"
```

Expected: `{"rows":[...]}` with the newest value per metric.

### Live stream

```sh
curl -N -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8080/stream?machine=site-1-m001"
```

Expected: `: keep-alive` lines every few seconds. Run the site (section 5) while it's open, and `event: summary` lines appear. Stop with Ctrl+C.

### Metric names (for choosing an alert metric)

```sh
curl -H "Authorization: Bearer $TOKEN" "http://localhost:8080/metrics"
```

Expected: `{"metrics":["metric.00","metric.01", ...]}`, the distinct metrics the tenant stored in the last 6 hours, sorted by name. Empty (`{"metrics":[]}`) until the site has run. Operators and managers can both read it.

### Alerts

List alerts (operator or manager). `limit` is optional, from 1 to 200, default 50:

```sh
curl -H "Authorization: Bearer $TOKEN" "http://localhost:8080/alerts?limit=10"
```

Expected: `{"alerts":[...]}`, newest first. Empty until a rule fires.

Create a rule (operator only). The rule fires when a metric's window mean is above the threshold:

```sh
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"metric":"metric.00","comparator":">","threshold":60}' \
  http://localhost:8080/alerts/rules
```

Expected: HTTP 201 with the stored rule, including its `rule_id`. The tenant is taken from the token; any `tenant_id` in the body is ignored.

Acknowledge an alert (operator only). Use an `alert_id` from the list above:

```sh
curl -X POST -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8080/alerts/acknowledge?alert=<alert_id>"
```

Expected: the acknowledged alert, with `acknowledged_at` and `acknowledged_by`. A second call returns 404, because it's already acknowledged.

### Refusals (security checks)

Without a token, every route refuses:

```sh
curl -i "http://localhost:8080/history?machine=site-1-m001&from=$FROM&to=$TO"
```

Expected: `HTTP/1.1 401 Unauthorized` with `{"error":"unauthenticated"}`. The query API also logs a line such as `"msg":"request refused"` with the status and path, never the token.

A manager calling a write route gets 403:

```sh
MGR=$(node packages/query/dist/dev-token-cli.js --tenant tenant-a --role manager)
curl -i -X POST -H "Authorization: Bearer $MGR" -H "Content-Type: application/json" \
  -d '{"metric":"metric.00","comparator":">","threshold":60}' http://localhost:8080/alerts/rules
```

Expected: `HTTP/1.1 403 Forbidden`.

---

## 8. Use the UI

Stop any Vite server still running on port 5173 first. If you see `Found another Vite dev process`, find its process ID with the message and stop it:

```sh
kill <PID>
```

Start the UI:

```sh
npm run dev -w @monitor/ui
```

Expected: a line such as `Local: http://localhost:5173/`. Open that address.

The page has four tabs: **History**, **Latest values**, **Live** and **Alerts**.

1. Paste the token from section 6 into the token field and submit. It's kept in memory only, so reloading the page asks for it again.

2. **History**: enter a machine, for example `site-1-m001`, choose a window (`1 hour` or `6 hours`), tick the metrics you want (the first one is ticked by default), then press **Show history**.
   - The chart uses one shared scale for all the lines, with gridlines at each value and time tick.
   - Move the cursor over the chart: a dashed line marks that time, and a line below lists each shown metric's nearest reading.
   - The legend colour swatch matches each line.

3. **Latest values**: enter a machine and press **Show latest values**.
   - Each metric shows its newest value, a bar that compares it with the machine's other values, the window time and the quality of the reading.
   - The bars compare metrics within one machine only. They don't say whether a value is high in absolute terms.

4. **Live**: enter a machine and press **Start live view**. The status reads **Connecting…**, then **Live** as soon as the stream opens. Values appear when new data arrives, so run the site again (section 5) while the view is open. Press **Stop** to end the stream.

5. **Alerts**: the tab opens with the form and the list.
   - **New alert rule** (operators): choose a metric from the dropdown. It's filled from the metrics the tenant stored in the last six hours, so run the site first if it says *Loading…* or shows no metrics. Choose `above` or `below`, type a threshold, and press **Create rule**. A saved rule shows *Rule saved: metric.00 > 60*. A refused rule shows why (for example *Only operators can create alert rules.* for a manager).
   - **Alerts list**: each fired alert shows when it fired, its machine, its metric, its value and its state, **open** or **acknowledged**. Press **Refresh** to reload.
   - **Acknowledge** (operators): press it on an open alert. The row changes to *acknowledged by* your subject name. If the alert was already acknowledged or is gone, the page says so. A manager who presses it sees *Only operators can acknowledge alerts.*
   - The UI doesn't read roles from the token. Managers can see the buttons, and the server refuses their actions with 403.

If the page says the token was refused, create a new token (section 6) and paste it again.

---

## 9. Outage test (fault tolerance)

This test cuts the link from a site to the central NATS in the middle of sending data, then restores it. It checks that every summary is stored exactly once.

```sh
./deploy/fault/outage-test.sh
```

Expected: the script starts the Toxiproxy-routed site, cuts and restores the link, and ends with:

```
PASS: 500 summaries stored exactly once
```

If it prints `FAIL`, run it once more. A repeated failure means the link or the database needs a restart.

---

## 10. Alerts end to end (check)

You can do this in the UI (section 8, Alerts) or with SQL. The SQL version adds a rule that fires on every window, for `tenant-a`:

```sh
$COMPOSE exec central-timescaledb psql -U monitor -d monitor \
  -c "INSERT INTO alert_rules (tenant_id, metric, comparator, threshold) VALUES ('tenant-a', 'metric.00', '>', -1000000);"
```

Expected: `INSERT 0 1`.

Run the site again (section 5), then read the alerts table:

```sh
$COMPOSE exec central-timescaledb psql -U monitor -d monitor \
  -c "SELECT machine_id, metric, value, fired_at FROM alerts ORDER BY fired_at DESC LIMIT 5;"
```

Expected: rows for `metric.00` on several machines.

Remove the test rule afterwards:

```sh
$COMPOSE exec central-timescaledb psql -U monitor -d monitor \
  -c "DELETE FROM alert_rules WHERE tenant_id = 'tenant-a' AND metric = 'metric.00' AND threshold = -1000000;"
```

Expected: `DELETE 1`. The alerts it fired stay in the table; only the rule is removed.

---

## 11. Logs and troubleshooting

```sh
$COMPOSE logs query-api | tail -30
$COMPOSE logs collector | tail -30
$COMPOSE ps
```

Common problems:

| Symptom | Likely cause | Fix |
|---|---|---|
| `relation "summaries" does not exist` in the collector log | migrations not applied | section 4.3 |
| UI says the token is refused | token expired (8 hours) or created with another key | section 6 |
| Live stays on **Connecting…** with no values | no data arrived after the view opened | run the site while the view is open |
| Alerts form stays on *Loading…* or has no metrics | no samples in the last 6 hours | run the site (section 5) |
| Alerts list is empty | no rule has fired yet | create a rule (section 8) or run the SQL check (section 10) |
| Acknowledge says *Only operators* | you are signed in with a manager token | create an operator token (section 6) |
| `Found another Vite dev process` | Vite still running from before | `kill <PID>` as in section 8 |
| `query-api` not responding on 8080 | container not running | `$COMPOSE ps`, then `$COMPOSE up -d query-api` |
| `ExperimentalWarning: SQLite` on the site | expected: the disk outbox uses `node:sqlite` | none; harmless |

---

## 12. Stop, delete and clean up

Run these from the project folder. Read the warnings before running anything that deletes data.

### 12.1 Stop the project, keep the data

```sh
$COMPOSE down
```

Stops and removes this project's containers and network. The database and NATS data stay in their volumes, so the next `up` starts with the same history and alerts.

### 12.2 Stop the project and delete its data

```sh
$COMPOSE down -v
```

Also deletes this project's volumes (named `monitor-local_...`). **This deletes every stored sample, summary, alert and rule.** Use it for a clean start, as in section 4.

### 12.3 Also delete the images built for this project

```sh
$COMPOSE down -v --rmi local
```

Removes the images the Compose file builds (`monitor-local-collector`, `monitor-local-query-api`, `monitor-local-site-1` and so on). The next `up --build` rebuilds them, which takes about 40 seconds.

### 12.4 Remove leftover containers of this project only

If a container from this project is still listed after `down`, remove only the containers that carry this project's label:

```sh
docker ps -aq --filter label=com.docker.compose.project=monitor-local | xargs -r docker rm -f
```

Check first what it will remove:

```sh
docker ps -a --filter label=com.docker.compose.project=monitor-local
```

### 12.5 See the volumes and remove one by hand

```sh
docker volume ls --filter name=monitor-local
docker volume rm <volume-name>
```

Only remove a volume after you have stopped its containers. `docker volume rm` refuses to remove a volume that is still in use, which is a useful safeguard.

### 12.6 Remove every container on the machine (careful)

This removes **all** containers, including ones from other projects. On this machine that includes `site-agents-1` and `site-aggregator-1`, which are not part of this project and were left running on purpose. Only run it if you are sure:

```sh
docker rm -f $(docker ps -aq)
```

To remove only the stopped containers, which keeps running ones:

```sh
docker container prune
```

Docker asks for confirmation. Stopped containers are removed; no volumes are touched.

### 12.7 Remove unused leftovers (dangling images, networks)

```sh
docker system prune
```

Removes stopped containers, unused networks and dangling images, and asks for confirmation. It does **not** remove volumes unless you add `--volumes`. Don't add `--volumes` unless you want to delete all unused volumes on the machine, including the database.

### 12.8 Stop the UI

Press **Ctrl+C** in the terminal where `npm run dev -w @monitor/ui` is running.

### 12.9 Remove the dev signing keys (optional)

```sh
rm -rf deploy/dev/keys
```

Every token you have signed becomes invalid. The next `dev-token-cli` call creates a new key pair and new tokens.

### 12.10 Remove build output (optional)

```sh
rm -rf packages/*/dist packages/*/dist-test
```

Only generated files are removed. `npm run build` recreates them.

---

## 13. What the system does

- **Simulated site** (`site-1`): generates 3000 samples for 10 machines and 50 metrics, aggregates them into one-minute windows, and sends them to central NATS.
- **Collector**: reads batches from NATS, validates them against the schema, checks the tenant and site match the message subject, stores summaries in TimescaleDB (duplicates are skipped), and evaluates alert rules on each stored batch of one-minute windows.
- **TimescaleDB**: stores raw samples and summaries for 6 hours. Alerts and rules are kept with no expiry.
- **Query API**: serves history, latest values, live streams, the metric list, alerts and rules. Every request needs a valid token. The tenant and roles come from the token, never from the URL or body.
- **UI**: History, Latest values, Live and Alerts, using the query API through the Vite proxy on `/api`.
- **Outage test**: proves the site buffers and retries across a cut link without losing or duplicating data (requirement R7).
- **Requirements covered locally**: tenant isolation (R5), roles (R6), history limited to 6 hours (R4), fault tolerance (R7), live updates for one machine (R1, R2), and alerts.

Not in the local setup: the production deployment and the per-site leaf node. Those are the next steps beyond local development.
