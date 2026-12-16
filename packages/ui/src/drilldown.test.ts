import { test } from "node:test";
import assert from "node:assert/strict";
import { sortByMetric } from "./drilldown.js";
import type { HistoryRow } from "./series.js";

const row = (metric: string): HistoryRow => ({ metric, event_time: "2026-01-01T00:00:00Z", value: 1, quality: "good" });

test("orders the rows by metric name", () => {
  assert.deepEqual(
    sortByMetric([row("metric.02"), row("metric.00"), row("metric.01")]).map((r) => r.metric),
    ["metric.00", "metric.01", "metric.02"],
  );
});

test("does not change the array it was given", () => {
  const input = [row("metric.01"), row("metric.00")];
  sortByMetric(input);
  assert.deepEqual(
    input.map((r) => r.metric),
    ["metric.01", "metric.00"],
  );
});
