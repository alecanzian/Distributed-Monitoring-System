/** One row from GET /history or GET /machine, as the query API returns it. */
export interface HistoryRow {
  metric: string;
  event_time: string;
  value: number;
  quality: "good" | "uncertain" | "bad";
}

export interface Point {
  /** Event time in epoch milliseconds. */
  t: number;
  value: number;
}

export interface MetricSeries {
  metric: string;
  points: Point[];
}

/**
 * Groups history rows into one series per metric, with points in time order.
 * Samples flagged bad are left out, so a faulty reading never draws as a value.
 * Uncertain samples are kept. A time that cannot be read is an error, because it
 * means the API returned data the chart cannot place.
 */
export function toSeries(rows: readonly HistoryRow[]): MetricSeries[] {
  const byMetric = new Map<string, Point[]>();

  for (const row of rows) {
    if (row.quality === "bad") continue;
    const t = Date.parse(row.event_time);
    if (Number.isNaN(t)) throw new RangeError(`unreadable event_time: ${row.event_time}`);

    const points = byMetric.get(row.metric) ?? [];
    points.push({ t, value: row.value });
    byMetric.set(row.metric, points);
  }

  return [...byMetric.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([metric, points]) => ({ metric, points: points.sort((p, q) => p.t - q.t) }));
}
