import type { HistoryRow } from "./series.js";

/** Returns a copy of the rows ordered by metric name, so the table reads in a stable order. */
export function sortByMetric(rows: readonly HistoryRow[]): HistoryRow[] {
  return [...rows].sort((a, b) => (a.metric < b.metric ? -1 : a.metric > b.metric ? 1 : 0));
}

/** The lowest and highest value across the rows, or null when there are none. */
export function valueRange(rows: readonly HistoryRow[]): { min: number; max: number } | null {
  let range: { min: number; max: number } | null = null;
  for (const r of rows) {
    if (range === null) range = { min: r.value, max: r.value };
    else {
      range.min = Math.min(range.min, r.value);
      range.max = Math.max(range.max, r.value);
    }
  }
  return range;
}

/**
 * Where a value sits between the lowest and highest value of the machine, as a bar length
 * from 0 to 100. A machine whose values are all equal gets a half-length bar.
 */
export function barPercent(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max)) {
    throw new RangeError("bar values must be finite");
  }
  if (max === min) return 50;
  return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
}
