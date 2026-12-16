import type { Sample } from "@monitor/contracts";

/**
 * Summary of one metric of one machine over one time window.
 * Samples flagged `bad` are counted but left out of min, max and mean,
 * so a faulty reading cannot distort the statistics.
 */
export interface WindowSummary {
  tenant_id: string;
  site_id: string;
  machine_id: string;
  metric: string;
  window_start_ms: number;
  window_ms: number;
  count: number;
  bad_count: number;
  min: number | null;
  max: number | null;
  mean: number | null;
}

interface Accumulator {
  tenant_id: string;
  site_id: string;
  machine_id: string;
  metric: string;
  window_start_ms: number;
  count: number;
  bad_count: number;
  n: number;
  sum: number;
  min: number;
  max: number;
}

/**
 * Groups samples by machine, metric and time window, and summarizes each group.
 * A sample exactly on a window boundary belongs to the window that starts there.
 * The output is sorted so the same input always gives the same output.
 */
export function summarize(samples: Iterable<Sample>, windowMs: number): WindowSummary[] {
  if (!Number.isInteger(windowMs) || windowMs <= 0) {
    throw new RangeError(`windowMs must be a positive integer, got ${windowMs}`);
  }

  const groups = new Map<string, Accumulator>();

  for (const sample of samples) {
    const windowStart = Math.floor(sample.event_time_ms / windowMs) * windowMs;
    const key = [sample.tenant_id, sample.site_id, sample.machine_id, sample.metric, windowStart].join("\u0000");

    let acc = groups.get(key);
    if (!acc) {
      acc = {
        tenant_id: sample.tenant_id,
        site_id: sample.site_id,
        machine_id: sample.machine_id,
        metric: sample.metric,
        window_start_ms: windowStart,
        count: 0,
        bad_count: 0,
        n: 0,
        sum: 0,
        min: Number.POSITIVE_INFINITY,
        max: Number.NEGATIVE_INFINITY,
      };
      groups.set(key, acc);
    }

    acc.count += 1;
    if (sample.quality === "bad") {
      acc.bad_count += 1;
      continue;
    }
    acc.n += 1;
    acc.sum += sample.value;
    acc.min = Math.min(acc.min, sample.value);
    acc.max = Math.max(acc.max, sample.value);
  }

  return [...groups.values()]
    .sort((a, b) =>
      compare(a.tenant_id, b.tenant_id) ||
      compare(a.site_id, b.site_id) ||
      compare(a.machine_id, b.machine_id) ||
      compare(a.metric, b.metric) ||
      a.window_start_ms - b.window_start_ms,
    )
    .map((acc) => ({
      tenant_id: acc.tenant_id,
      site_id: acc.site_id,
      machine_id: acc.machine_id,
      metric: acc.metric,
      window_start_ms: acc.window_start_ms,
      window_ms: windowMs,
      count: acc.count,
      bad_count: acc.bad_count,
      min: acc.n > 0 ? acc.min : null,
      max: acc.n > 0 ? acc.max : null,
      mean: acc.n > 0 ? acc.sum / acc.n : null,
    }));
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
