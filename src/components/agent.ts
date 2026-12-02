import { RefusedError } from "../core/retry.js";
import type { AgentConfig, Sample } from "../core/types.js";

/** Metrics per machine (A2). */
export const METRIC_COUNT = 50;

export function metricName(index: number): string {
  return `metric_${String(index).padStart(2, "0")}`;
}

/**
 * Advance a simulated machine by one step: each metric random-walks within 0..100.
 * `random` returns a number in [0, 1); injected so tests are deterministic.
 */
export function nextValues(previous: number[], random: () => number = Math.random): number[] {
  return previous.map((v) => {
    const step = (random() - 0.5) * 2;
    return Math.min(100, Math.max(0, v + step));
  });
}

export function buildSamples(machineId: string, site: string, ts: number, values: number[]): Sample[] {
  return values.map((value, i) => ({
    machineId,
    site,
    metric: metricName(i),
    value: Math.round(value * 100) / 100,
    ts,
  }));
}

/** Enroll one agent through its local aggregator. Returns its configuration and credential. */
export async function enrollAgent(aggregatorUrl: string, token: string): Promise<AgentConfig> {
  const res = await fetch(`${aggregatorUrl}/enroll/agent`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (res.status === 401) throw new RefusedError("agent token refused", 401);
  if (!res.ok) throw new Error(`aggregator answered ${res.status} to agent enrollment`);
  return (await res.json()) as AgentConfig;
}

/**
 * Simulated agent for one machine: every interval it produces its metrics and posts
 * them to its aggregator with its credential. Stands in for real machines in this version.
 */
export function startAgent(opts: { aggregatorUrl: string; config: AgentConfig }): () => void {
  const { aggregatorUrl, config } = opts;
  let values = Array.from({ length: METRIC_COUNT }, () => 50);

  const timer = setInterval(async () => {
    values = nextValues(values);
    const samples = buildSamples(config.machineId, config.site, Date.now(), values);
    try {
      const res = await fetch(`${aggregatorUrl}/samples`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-agent-credential": config.credential },
        body: JSON.stringify({ samples }),
      });
      if (!res.ok) console.error(`agent ${config.machineId}: aggregator answered ${res.status}`);
    } catch (err) {
      console.error(`agent ${config.machineId}: aggregator unreachable:`, err);
    }
  }, config.intervalMs);

  return () => clearInterval(timer);
}
