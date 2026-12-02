# Real host data with node_exporter

Agents can read real machine metrics instead of simulated ones. The agent scrapes a
Prometheus [node_exporter](https://github.com/prometheus/node_exporter) on its machine every interval,
converts the gauges it needs into percentages (0..100, the same scale as the simulated metrics), and sends them through the
normal path: agent → site aggregator → central collector.

## Metrics

| Metric               | From node_exporter                                                  |
|----------------------|---------------------------------------------------------------------|
| `cpu_load_pct`       | `node_load1` / number of CPUs (`node_cpu_seconds_total` cpu labels), capped at 100 |
| `memory_used_pct`    | 1 − `node_memory_MemAvailable_bytes` / `node_memory_MemTotal_bytes` |
| `swap_used_pct`      | 1 − `node_memory_SwapFree_bytes` / `node_memory_SwapTotal_bytes` (omitted without swap) |
| `disk_root_used_pct` | 1 − `node_filesystem_avail_bytes` / `node_filesystem_size_bytes`, mount point `/` only |

A metric whose inputs are missing is left out rather than guessed. An unreachable exporter is logged by the
agent; no samples are sent for that interval, so the machine turns `down` after 30 s, as for any silent agent.

## Why node_exporter, and why Docker

- node_exporter is the standard host exporter; it is small, read-only and needs no configuration.
- It runs in Docker in the same way as the rest of the system, so nothing is installed on the host.
- It needs the host's network namespace (so its port is the host's port) and the host's root filesystem and
  process list (so it reports the host, not the container). That is why it uses `network_mode: host`,
  `pid: host` and `/:/host:ro,rslave` with `--path.rootfs=/host`.

## Provision the lab site (one host)

From the repository root, with Docker only:

```sh
docker compose up -d collector api node-exporter
docker compose --profile tools run --rm --user "$(id -u):$(id -g)" provision \
  http://collector:3001 lab lab-host \
  --source node_exporter --exporter-url http://host.docker.internal:9100 \
  --out /work/.lab.env --collector-url http://collector:3001
docker compose up -d aggregator-lab agent-lab
```

- `--exporter-url` is seen from the agent container. `host.docker.internal` maps to the host (`extra_hosts: host-gateway`).
- For more than one machine, give one exporter URL per machine, comma-separated, in the same order as the machine names.
- The lab site has its own aggregator and agents, so it does not touch the simulated `site-a`.
- Open http://localhost:3000, click `lab` → `lab-host`, and choose a metric in the drop-down.

## Other machines on the LAN

Run node_exporter on each machine (its Docker image, same flags as above, or the package for the OS) and
provision a site on the central side with `--source node_exporter --exporter-url http://<machine-ip>:9100`.
The exporter port must be reachable from the site's agent; nothing in this repository exposes it to the internet.

## Limits

- The exporter is read without authentication; keep port 9100 on the LAN only.
- The lab stack writes `./data/lab-*` and `.lab.env` (secrets). Both are git-ignored.
- Counter-based metrics (network, disk I/O rates) are not converted yet; only the four gauges above.
