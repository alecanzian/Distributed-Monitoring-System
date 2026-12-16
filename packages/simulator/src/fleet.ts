import { Batch, MAX_SAMPLES_PER_BATCH, SCHEMA_VERSION, type Sample } from "@monitor/contracts";

export interface FleetOptions {
  tenantId: string;
  siteId: string;
  machines: number;
  metrics: number;
  intervalMs: number;
  seed: number;
}

/** Small seeded PRNG (mulberry32), so the same seed always produces the same fleet. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Machine types differ on purpose (C1): the same metric name can mean different things per type. */
const MACHINE_TYPES = ["linux-server", "edge-gateway", "plc"] as const;

/**
 * Produces the batches a site would send, one round per interval.
 * Each round yields every machine's metrics, split into batches within the contract limit.
 */
export function* generateBatches(
  options: FleetOptions,
  ticks: number,
  startMs = 0,
): Generator<Batch> {
  const random = mulberry32(options.seed);

  for (let tick = 0; tick < ticks; tick++) {
    const eventTime = startMs + tick * options.intervalMs;
    const samples: Sample[] = [];

    for (let m = 0; m < options.machines; m++) {
      const machineId = `${options.siteId}-m${String(m).padStart(3, "0")}`;
      const machineType = MACHINE_TYPES[m % MACHINE_TYPES.length] ?? MACHINE_TYPES[0];

      for (let k = 0; k < options.metrics; k++) {
        samples.push({
          v: SCHEMA_VERSION,
          tenant_id: options.tenantId,
          site_id: options.siteId,
          machine_id: machineId,
          machine_type: machineType,
          metric: `metric.${String(k).padStart(2, "0")}`,
          value: Math.round(random() * 100_000) / 1000,
          quality: random() < 0.99 ? "good" : "uncertain",
          event_time_ms: eventTime,
          seq: tick,
        });
      }
    }

    for (let chunk = 0; chunk * MAX_SAMPLES_PER_BATCH < samples.length; chunk++) {
      yield {
        v: SCHEMA_VERSION,
        tenant_id: options.tenantId,
        site_id: options.siteId,
        batch_id: `${options.siteId}-${tick}-${chunk}`,
        sent_at_ms: eventTime,
        samples: samples.slice(chunk * MAX_SAMPLES_PER_BATCH, (chunk + 1) * MAX_SAMPLES_PER_BATCH),
      };
    }
  }
}

