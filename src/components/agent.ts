import { canonicalPercentages, parseExposition } from "../core/exporter.js";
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

/** Read one scrape of a node_exporter and turn it into samples for this machine. */
export async function scrapeNodeExporter(url: string, machineId: string, site: string): Promise<Sample[]> {
  const res = await fetch(`${url}/metrics`);
  if (!res.ok) throw new Error(`node_exporter answered ${res.status}`);
  const readings = canonicalPercentages(parseExposition(await res.text()));
  const ts = Date.now();
  return Object.entries(readings).map(([metric, value]) => ({
    machineId,
    site,
    metric,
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
 * Agent for one machine: every interval it reads its values (simulated, or from a node_exporter)
 * and posts them to its aggregator with its credential.
 */
export function startAgent(opts: { aggregatorUrl: string; config: AgentConfig }): () => void {
  const { aggregatorUrl, config } = opts;
  let values = Array.from({ length: METRIC_COUNT }, () => 50);

  const timer = setInterval(async () => {
    let samples: Sample[];
    try {
      if (config.source?.kind === "node_exporter") {
        samples = await scrapeNodeExporter(config.source.url, config.machineId, config.site);
      } else {
        values = nextValues(values);
        samples = buildSamples(config.machineId, config.site, Date.now(), values);
      }
    } catch (err) {
      console.error(`agent ${config.machineId}: source unreadable:`, (err as Error).message);
      return;
    }
    if (samples.length === 0) return;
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
