# @monitor/simulator

Generates the samples a site would send, without any real machines.

It writes one JSON batch per line to stdout. Settings come from environment variables and are validated at startup:

| Variable | Default | Meaning |
|---|---|---|
| `SIM_TENANT_ID` | `tenant-a` | tenant the samples belong to |
| `SIM_SITE_ID` | `site-1` | site the samples come from |
| `SIM_MACHINES` | `10` | machines at the site (max 200, U2) |
| `SIM_METRICS` | `50` | metrics per machine (A2) |
| `SIM_INTERVAL_MS` | `10000` | time between rounds (A1) |
| `SIM_TICKS` | `6` | number of rounds to generate |
| `SIM_SEED` | `42` | same seed, same output |

```sh
pnpm -r build
SIM_MACHINES=5 SIM_TICKS=2 node packages/simulator/dist/cli.js
```
