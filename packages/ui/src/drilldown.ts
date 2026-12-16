import type { HistoryRow } from "./series.js";

/** Returns a copy of the rows ordered by metric name, so the table reads in a stable order. */
export function sortByMetric(rows: readonly HistoryRow[]): HistoryRow[] {
  return [...rows].sort((a, b) => (a.metric < b.metric ? -1 : a.metric > b.metric ? 1 : 0));
}
