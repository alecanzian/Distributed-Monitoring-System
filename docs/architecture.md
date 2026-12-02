# Distributed Monitoring System — Architecture

Status: **draft for review**. Not yet implemented.

Sources:
- Components, protocols and ADR-001 to ADR-007: the project document (*Distributed Monitoring System — Architecture Kata*).
- Kata, requirements, scale, assumptions and quantified characteristics: the *Architecture Characteristics* document (KATA by Alessandro Canzian, 894004).

Where this document goes beyond those sources, the decision is marked **Proposed** in the ADR table (section 11) and listed for review.

---

## 1. Purpose and scope

The system collects health and performance data from a heterogeneous fleet of machines spread across several sites. It shows the state of the whole infrastructure in a live view, and it keeps monitoring a site when that site is cut off from the others. Several tenants (organisations) share the deployment. Each tenant's data, alerts and access are isolated from the others.

### 1.1 Requirements (from the kata)

| ID | Requirement |
|---|---|
| U1–U4 | Up to 100 tenants; up to 200 machines per tenant (hard limit); up to 20,000 machines in total; about 800 concurrent UI sessions at peak (average about 500). |
| R1 | Show each tenant's whole infrastructure as a live map of sites, machines and the links between them. |
| R2 | Show failing machines and degraded links within seconds. |
| R3 | Let an operator or manager zoom from the overview to the metrics of a single machine. |
| R4 | Show the history of the last few hours. |
| R5 | Isolate tenants: data, alerts and access are separated. |
| R6 | Operators act (acknowledge alerts, configure alert rules, add or remove machines); managers only view. |
| R7 | During link or machine errors, buffer the monitoring traffic and recover it later, without data loss. |
| R8 | Monitoring traffic must not saturate the site links. |
| C1 | Heterogeneous machines; the same metric may mean different things on different machines. |
| C2 | Some site links are unreliable. |
| C3 | Cloud-hosted and on-premises machines are reached the same way (location transparency). |

### 1.2 Scale and assumptions (from the characteristics document)

| ID | Assumption | Value |
|---|---|---|
| A1 | Sampling interval | Every 10 s per machine |
| A2 | Metrics | 50 per machine per 10 s = **5 samples/s per machine** |
| A3 | Load | 20,000 machines → **100,000 samples/s** nominal; one full tenant (200 machines) → 1,000 samples/s |
| A4 | Sample size | About 32 bytes on average (timestamp, entity and metric identifiers, value, quality flag) |
| A5 | Worst-case site | 1,000 samples/s ≈ 32 KB/s raw ≈ 256 kbit/s before batching and compression |
| A6 | Headroom | Sized for 2× nominal: **200,000 samples/s** fleet-wide |
| A7 | History window | Last 6 hours |
| A8 | Outage buffer | 2 hours at 1,000 samples/s ≈ 230 MB raw; **1 GB provisioned per site** (about 4× margin) |
| A9 | Replay rate | Capped at **5 Mbit/s per site** (≈ 19,500 samples/s); live traffic shares the cap; net drain ≈ 18,500 samples/s; a 2-hour backlog drains in about 6.5 minutes |
| A10 | Raw volume | ≈ 277 GB/day raw at 100,000 samples/s, so downsampling is required |

---

## 2. Architecture characteristics and targets

| Characteristic | Priority | Kata points | Quantified target |
|---|---|---|---|
| **Fault tolerance** | High | R2, C2, R7 | Zero data loss for outages up to 2 h at 1,000 samples/s per site. Backlog replayed at ≤ 5 Mbit/s per site, sharing the link with live traffic. |
| **Responsiveness** | Medium | R1, R2, R3, R4 | Failure visible in the UI at p95 < 15 s. Live latency p95 < 5 s. Machine drill-down p95 < 1 s. 6-hour history p95 < 2 s. |
| **Elasticity** | Medium | R2, R3 | Replay burst: 5 sites recovering at once = 97,500 samples/s, absorbed by the 100,000 samples/s spare capacity. UI session burst: 800 concurrent sessions. |
| **Simplicity** | Medium | C1, R5, R6 | Exactly two tenant roles (operator, manager). Minimum number of components; simplest path from machine to UI. |
| **Evolvability** | Medium | C1, C3 | A new machine type or metric mapping changes only its adapter (driver); 0 lines changed in the core repository. A change to one metric's meaning touches at most one adapter module. |
| **Testability** | High | R5, R6, R7 | ≥ 80% line coverage on core logic. Fault-injection suite (outages from 1 min to 2 h) runs in under 15 min in CI. 100% of endpoints covered by authorisation tests. |

---

## 3. Components

### 3.1 Logical components

| Component | Responsibility | Where it runs |
|---|---|---|
| **Driver** | Maps a request to the native command or API of one source type and returns normalised data. Hides hardware and protocol details (SNMP, Redfish, vendor APIs, cloud APIs). One driver process per source type, per node. Out of process. | Same node as the agent |
| **Agent** | Sender of pull requests to the drivers. Owns scheduling, driver lifecycle (restart with back-off, mark entities stale), normalisation (registry of canonical metrics) and the local sample buffer. | One per monitored node |
| **Local aggregator** | Aggregates fine-grained samples to reduce their size, buffers them during link outages, applies the replay rate cap and forwards them to the broker. | One per site |
| **Broker** | Ingestion queue (MQTT pub/sub). Decouples aggregators from the collector in time and space. | Central, Docker (Mosquitto) |
| **Central collector** | Consumes all site samples, writes them to storage, publishes live updates per tenant and evaluates alert rules. | Central modular monolith |
| **Query API** | Serves the UI: snapshot, history, drill-down (REST) and live updates (WebSocket). Enforces tenant isolation and roles. | Central modular monolith |
| **Time-series store** | Stores raw samples and downsampled aggregates. | Central, TimescaleDB |
| **UI** | Live map of sites, machines and links; failure and degradation views; drill-down; history. | Browser, served by the Query API |

### 3.2 Deployment units

| Unit | Contains | Count |
|---|---|---|
| Node | Agent + driver processes | one per machine (up to 20,000) |
| Site | Local aggregator | one per site |
| Central | Collector, Query API, alerting (modular monolith, modules separated by queue and store interfaces) | one deployable |
| Central infrastructure | Broker, TimescaleDB | one each (containers) |

### 3.3 Container diagram

```mermaid
flowchart TB
  subgraph Site["Site (× M)"]
    subgraph Node["Node (× N)"]
      D["Driver (plug-in process)"]
      A["Agent"]
      D -- "P1 gRPC over Unix socket" --> A
    end
    A -- "P2 gRPC batches" --> AG["Local aggregator"]
  end
  AG -- "P3 MQTT QoS 1, rate-capped" --> B[("Broker (MQTT)")]
  B -- "P4 subscribe samples" --> C["Central collector"]
  C -- "P5 batched writes" --> T[("TimescaleDB")]
  T -- "P10 reads" --> Q["Query API"]
  C -- "P6 publish live per tenant" --> B
  B -- "P7 subscribe live" --> Q
  Q -- "P8 WebSocket live" --> U["UI (browser)"]
  U -- "P9 REST snapshot / history / drill-down" --> Q
  C -- "P11 publish alerts" --> B
```

---

## 4. Protocols and interactions

Each interaction is chosen from the coupling it needs: an immediate answer, a producer that must survive consumer downtime, a producer that must not know its consumers, or a local call inside one deployable.

| # | From → To | Coupling needed | Style | Protocol / tool | Notes |
|---|---|---|---|---|---|
| P1 | Agent ↔ Driver | Immediate answer; local | RPC (pull) | gRPC over Unix domain socket | Operations: `Describe`, `Discover`, `Collect`. Subprocess boundary keeps fault isolation. ADR-001. |
| P2 | Agent → Local aggregator | Immediate answer; LAN | RPC push, batched | gRPC over HTTP/2 | `PushBatch` every 1 s (see §7). Failure → agent buffers and replays. ADR-006. |
| P3 | Aggregator → Broker | Producer survives consumer downtime; bursts absorbed | Pub/sub via queue | MQTT 5, QoS 1 | Topic `sites/{siteId}/samples`. Replay rate-capped to 5 Mbit/s. Uplink buffer during link outage. ADR-002. |
| P3a | Aggregator → Broker (status) | Liveness of the site | Pub/sub | MQTT, retained `sites/{siteId}/status` | Last-will message = `offline`; on connect = `online`. ADR-010. |
| P4 | Broker → Collector | Space decoupling | Subscription | MQTT, `sites/+/samples` (shared subscription) | At-least-once; duplicates removed on write (P5). |
| P5 | Collector → Time-series store | Same deployable | In-process DB client | TimescaleDB, batched `INSERT … ON CONFLICT DO NOTHING` | Dedup key `(ts, entity_id, metric)`. ADR-003. |
| P6 | Collector → Broker (live) | Producer does not know consumers | Pub/sub | MQTT, `live/{tenantId}` | Latest values per tenant, coalesced every 500 ms. Published before the DB write, so live latency is not tied to batching. ADR-011. |
| P7 | Broker → Query API (live) | Space decoupling | Subscription | MQTT, `live/#` | Query API routes by tenant and throttles per client. |
| P8 | Query API → UI (live) | Push, not polling | Push channel | WebSocket | One connection per session; server-side throttling; backpressure handled here. ADR-005. |
| P9 | UI → Query API | Request/response | RPC | REST (JSON) over HTTPS | `GET /api/snapshot`, `GET /api/history`, `GET /api/machines/{id}`. |
| P10 | Query API → Time-series store | Same deployable | In-process read | TimescaleDB SQL | Always filtered by tenant from the session token (R5). Downsampled tables for ranges > 1 h. |
| P11 | Collector → Broker (alerts) | Space decoupling; extensible consumers | Pub/sub | MQTT, `alerts.{tenantId}` | Notifiers (email, chat) subscribe later without touching the collector. Depth step. |
| P12 | Agent → Broker (registration) | Discovery without the aggregator knowing agents | Pub/sub | MQTT, `registration` | New hardware announces itself with its entity descriptors. Depth step; skeleton uses static configuration. |
| P13 | Agent → Aggregator (heartbeat) | — | Implicit | Part of P2 | Each flush is also the heartbeat, so an idle agent still flushes. |

### 4.1 Data contracts

Protobuf schemas in `proto/` are the single source for P1, P2, P3 and P4 payloads.

```proto
// Driver contract (P1)
service Driver {
  rpc Describe (Empty) returns (DriverInfo);        // name, version, metric catalogue
  rpc Discover (Empty) returns (EntityList);        // entities and their relations
  rpc Collect (CollectRequest) returns (SampleList); // one value per requested metric
}

message Sample {
  string tenant_id = 1;
  string entity_id = 2;
  string metric = 3;       // canonical name, e.g. cpu.utilization (unit in catalogue)
  double value = 4;
  int64  ts_ms = 5;        // source timestamp, set by the agent (ADR-007)
  Quality quality = 6;     // GOOD | UNCERTAIN | BAD
}

message SampleBatch {
  string site_id = 1;
  string agent_id = 2;
  uint64 seq = 3;          // per-agent sequence, for ordering and diagnostics
  repeated Sample samples = 4;
}
```

Entity descriptors carry `tenant_id`, `entity_id`, `site_id`, `kind`, attributes and relations (used for the topology view, R1).

### 4.2 Topics

| Topic | Publisher | Subscriber | QoS | Payload |
|---|---|---|---|---|
| `sites/{siteId}/samples` | Aggregator | Collector | 1 | `SampleBatch` |
| `sites/{siteId}/status` (retained) | Aggregator (LWT) | Collector | 1 | `online` / `offline` |
| `live/{tenantId}` | Collector | Query API | 0 | Coalesced latest values |
| `alerts.{tenantId}` | Collector | Notifiers | 1 | Alert event |
| `registration` | Agent | Collector | 1 | Entity descriptors |

---

## 5. Data model and tenancy

- **Tenant** is part of every sample and every entity. Samples from a site can belong to several tenants.
- **Storage:** one hypertable `samples(ts, tenant_id, site_id, entity_id, metric, value, quality)` with a unique index on `(ts, entity_id, metric)` for idempotent writes. Continuous aggregates produce 1-minute and 1-hour rollups.
- **Retention:** raw samples are not kept long-term (A10). Retention periods are set in the depth step; the characteristics document does not give them.
- **Tenant isolation (R5):** the Query API takes the tenant from the authenticated session and adds it to every query. Broker topics are per tenant for live data. The collector does not expose any cross-tenant query.

---

## 6. Liveness and fault handling

| Situation | Detection | Reaction |
|---|---|---|
| Machine or driver down | No samples for one collection interval (10 s) | Entity marked **stale** in the UI (R2). Agent restarts the driver with back-off. |
| Agent down | No samples from the agent's entities | Entities marked stale. No special protocol needed. |
| Aggregator down | Broker sees the connection drop (last-will) | Site marked **unreachable**, not "everything failed". Agents buffer locally (ADR-006) and replay on recovery. |
| Site ↔ broker link cut | Broker sees the connection drop (keep-alive timeout) | Site marked unreachable. Aggregator buffers the uplink (1 GB, A8). |
| Link restored | Aggregator reconnects and publishes `online` | Replay starts at ≤ 5 Mbit/s, sharing the link with live traffic (A9). |
| Collector restart | Broker keeps queuing (QoS 1) | Collector resumes from its subscription; duplicates removed by the dedup key. |
| Store restart | Write error | Collector retries the batch; QoS 1 keeps the data in the broker meanwhile. |
| Broker down | Aggregator cannot publish | Aggregator buffers the uplink. **Single point of failure, accepted for now** (see §10). |

Sample timestamps are set by the agent at collection time. There is no global clock. Ordering is kept per entity only (ADR-007).

---

## 7. Latency budget (live path, target p95 < 5 s)

| Step | Budget |
|---|---|
| Agent batch flush | ≤ 1 s |
| Agent to aggregator (LAN) | ms |
| Aggregator batching window | ≤ 0.5 s |
| Broker | ms |
| Collector coalescing (P6) | ≤ 0.5 s |
| Query API fan-out and WebSocket | ms |
| **Worst case, nominal** | **≈ 2 s** |
| Margin for p95 tails, replays and retries | ≈ 3 s |

The live path publishes before the database write, so storage batching does not add to live latency.

---

## 8. Security

- **Authentication:** each user has a token carrying a tenant ID and a role (operator or manager). The Query API checks it on every endpoint and on WebSocket connect. (ADR-012, proposed.)
- **Authorisation:** operators can act (acknowledge alerts, edit rules, add or remove machines); managers can only read (R6). Verified by authorisation tests on every endpoint.
- **Transport:** TLS on the broker, on gRPC between agents and aggregators, and on the WebSocket and REST endpoints. Each component has its own credentials.
- **Brokers:** per-component MQTT users; the Query API subscribes to live topics only.

---

## 9. Repository layout (target)

```
proto/                 Protobuf schemas (driver contract, sample batches)
src/core/              Sizing, canonical data model, shared types, metric catalogue
src/agent/             Agent: driver manager, scheduler, normalisation, buffer, uplink
src/aggregator/        Local aggregator: batching, uplink buffer, rate cap
src/central/collector/ Consume samples, write storage, publish live, evaluate alerts
src/central/query/     REST and WebSocket API, tenant and role enforcement
src/central/storage/   TimescaleDB adapter (writes, reads, rollups)
src/central/alerting/  Alert rules and notification events (depth step)
drivers/               Driver processes (simulated, then DMTF, SNMP, mock cloud)
web/                   Single-page UI served by the Query API
tests/                 Unit and pipeline tests
simulation/            Fault-injection suite (outages 1 min to 2 h)
deploy/                Docker Compose: broker, TimescaleDB, collector, aggregator, agents
docs/                  This document and ADRs
```

Module boundaries in `src/central/` follow the broker and store interfaces, so a module can be extracted into its own service later without changing the others (ADR-004).

---

## 10. Open items and accepted risks

- **Broker is a single point of failure.** Accepted for the skeleton. Revisit with a second broker or a broker bridge.
- **Aggregator is a per-site single point of failure.** Accepted (ADR-006): agents buffer and replay.
- **Two buffers, one owner each.** Aggregator buffers the uplink (link outage, 1 GB). Agent buffers samples when the aggregator is down (see ADR-014 for the proposed size).
- **Poller node** for devices that cannot host an agent (switch, PDU, BMC, SNMP/Redfish). Depth step.
- **R8 has no characteristic of its own** in the characteristics document. The 5 Mbit/s replay cap covers it in practice. To confirm: is that enough, or should a characteristic be added?
- **Sample size.** The 32-byte average (A4) must be checked with the real encoding in the overhead experiment.
- **Collector throughput.** A single Node.js collector must sustain 100,000 samples/s nominal (200,000 headroom). Measure it in the skeleton; the module boundaries allow splitting it later.
- **Retention periods** for raw and rolled-up data. Set in the depth step.
- **UI technology.** The smallest version uses plain HTML and JavaScript. Decide before the depth step whether it stays that way.

---

## 11. Architecture decision records

Status: **Accepted** means it comes from the project document or was confirmed by you. **Proposed** means I wrote it while drafting this document, for your review.

| ADR | Decision | Status |
|---|---|---|
| ADR-001 | Out-of-process drivers in the agent (microkernel). gRPC over Unix socket. | Accepted (project doc) |
| ADR-002 | MQTT QoS 1 as the ingestion broker (Mosquitto, Docker). Sizing corrected to 100,000 samples/s nominal per the characteristics document. | Accepted (project doc); numbers updated |
| ADR-003 | Idempotent writes; dedup on `(ts, entity_id, metric)`. | Accepted (project doc) |
| ADR-004 | Central side as a modular monolith with module boundaries on the broker and store interfaces. Scale updated to 20,000 machines. | Accepted (project doc); numbers updated |
| ADR-005 | Historical queries over REST; live updates pushed over WebSocket from a broker topic, with server-side throttling. | Accepted (project doc) |
| ADR-006 | Agent-local disk buffer with replay when the aggregator is down. No direct agent → collector path. | Accepted (project doc) |
| ADR-007 | Timestamps assigned at the source, never by the collector. Ordering per entity only. | Accepted (project doc) |
| ADR-008 | Implementation language: **Node.js and TypeScript**. Replaces the project document's suggestion of Go or Python, which you chose to replace. Reuses the smallest version's code and tooling. | Accepted (confirmed by you) |
| ADR-009 | Time-series store: **TimescaleDB**, with continuous aggregates for rollups. | Accepted (confirmed by you) |
| ADR-010 | Site liveness: MQTT last-will on `sites/{siteId}/status`. Entity liveness from sample absence. | Proposed (confirmed by you as part of liveness) |
| ADR-011 | Live updates: the collector publishes coalesced values per tenant on `live/{tenantId}`; the Query API subscribes. | Proposed (confirmed by you as part of live path) |
| ADR-012 | Authentication: token per user with tenant and role; TLS and per-component credentials on all links. | Proposed (confirmed by you) |
| ADR-013 | Protobuf schemas as the single contract for P1 to P4. | Proposed |
| ADR-014 | Local buffers in SQLite: aggregator uplink buffer (1 GB per site, A8); agent buffer sized for at least 2 hours of one machine (proposed 16 MB). | Proposed |

---

## 12. Walking skeleton (milestones)

Build vertically first, one thin path through every interaction in §4.

| # | Milestone | Definition of done |
|---|---|---|
| 0 | Data model and driver contract | `proto/` compiles; sample and driver messages agreed; a driver can be described and discovered |
| 1 | Driver subprocess and agent loop | Driver is spawned, agent polls it over the Unix socket (P1), samples land in the buffer and flush as a log line |
| 2 | Agent → aggregator → broker → collector → store | A sample is written to TimescaleDB < 5 s after collection (P2, P3, P4, P5) |
| 3 | Query API and UI | One metric visible live on a chart, updating without refresh (P6, P7, P8, P9, P10) |
| 4 | Resilience pass | Kill the driver: agent survives and the entity goes stale. Restart the store: collector resumes, no data lost. Cut the broker link: aggregator buffers and replays. |

Rule: every interaction in §4 is exercised, even if the processing in between is trivial. Features come later; the skeleton proves the shape.

**Depth steps (after the skeleton):** rollups and retention; alerting and notifications (P11); registration (P12); poller node; tenants, roles and authorisation tests; fault-injection suite; the replay rate cap as a tested property; the evidence experiments from the characteristics document.
