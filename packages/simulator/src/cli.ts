import { SimConfig } from "./config.js";
import { generateBatches } from "./fleet.js";

const parsed = SimConfig.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid simulator configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}
const config = parsed.data;

// Samples start at the current time, so a run lands inside the recent history window.
// One JSON batch per line on stdout, so the output can be piped into any consumer.
let samples = 0;
let batches = 0;
for (const batch of generateBatches(
  {
    tenantId: config.SIM_TENANT_ID,
    siteId: config.SIM_SITE_ID,
    machines: config.SIM_MACHINES,
    metrics: config.SIM_METRICS,
    intervalMs: config.SIM_INTERVAL_MS,
    seed: config.SIM_SEED,
  },
  config.SIM_TICKS,
  Date.now(),
)) {
  process.stdout.write(JSON.stringify(batch) + "\n");
  samples += batch.samples.length;
  batches += 1;
}

console.error(`simulator: site=${config.SIM_SITE_ID} batches=${batches} samples=${samples}`);
