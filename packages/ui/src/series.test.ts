import { test } from "node:test";
import assert from "node:assert/strict";
import { toSeries, type HistoryRow } from "./series.js";

const row = (metric: string, time: string, value: number, quality: HistoryRow["quality"] = "good"): HistoryRow => ({
  metric,
  event_time: time,
  value,
  quality,
});

test("groups rows into one series per metric, sorted by metric name", () => {
  const series = toSeries([row("metric.02", "2026-01-01T00:00:00Z", 2), row("metric.01", "2026-01-01T00:00:00Z", 1)]);
  assert.deepEqual(
    series.map((s) => s.metric),
    ["metric.01", "metric.02"],
  );
});

test("orders each metric's points by time, whatever the input order", () => {
  const series = toSeries([
    row("metric.00", "2026-01-01T00:00:20Z", 3),
    row("metric.00", "2026-01-01T00:00:00Z", 1),
    row("metric.00", "2026-01-01T00:00:10Z", 2),
  ]);
  assert.deepEqual(
    series[0]?.points.map((p) => p.value),
    [1, 2, 3],
  );
});

test("leaves out bad samples and keeps uncertain ones", () => {
  const series = toSeries([
    row("metric.00", "2026-01-01T00:00:00Z", 1, "good"),
    row("metric.00", "2026-01-01T00:00:10Z", 999, "bad"),
    row("metric.00", "2026-01-01T00:00:20Z", 2, "uncertain"),
  ]);
  assert.deepEqual(
    series[0]?.points.map((p) => p.value),
    [1, 2],
  );
});

test("reads times as epoch milliseconds", () => {
  const series = toSeries([row("metric.00", "2026-01-01T00:00:00Z", 1)]);
  assert.equal(series[0]?.points[0]?.t, Date.parse("2026-01-01T00:00:00Z"));
});

test("rejects a time it cannot read rather than drawing it at a wrong place", () => {
  assert.throws(() => toSeries([row("metric.00", "not a time", 1)]), RangeError);
});

test("returns no series for no rows", () => {
  assert.deepEqual(toSeries([]), []);
});
