/** The newest summary the live view holds for one metric. */
export interface LiveValue {
  metric: string;
  windowStart: string;
  /** Null when every sample in the window was bad, so there is no value to show. */
  mean: number | null;
  sampleCount: number;
}

export type LiveValues = Record<string, LiveValue>;

/** Reads one summary from a stream event. Anything that does not have the expected shape is refused. */
export function parseSummary(data: unknown): LiveValue | null {
  if (typeof data !== "object" || data === null) return null;
  const { metric, window_start, mean, sample_count } = data as Record<string, unknown>;
  if (typeof metric !== "string" || metric.length === 0) return null;
  if (typeof window_start !== "string" || !Number.isFinite(Date.parse(window_start))) return null;
  if (mean !== null && typeof mean !== "number") return null;
  if (typeof sample_count !== "number") return null;
  return { metric, windowStart: window_start, mean, sampleCount: sample_count };
}

/**
 * Merges one stream event into the view. For each metric the newest window wins, so a
 * replayed or older summary never replaces a newer value. The input is not changed.
 */
export function applyLiveEvent(values: LiveValues, data: unknown): LiveValues {
  const summary = parseSummary(data);
  if (summary === null) return values;

  const current = values[summary.metric];
  if (current !== undefined && Date.parse(current.windowStart) >= Date.parse(summary.windowStart)) {
    return values;
  }
  return { ...values, [summary.metric]: summary };
}

/** The view's values in metric-name order, the same order as the drill-down. */
export function sortedLive(values: LiveValues): LiveValue[] {
  return Object.values(values).sort((a, b) => a.metric.localeCompare(b.metric));
}
