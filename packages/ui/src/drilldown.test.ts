import { test } from "node:test";
import assert from "node:assert/strict";
import { barPercent, sortByMetric, valueRange } from "./drilldown.js";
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

test("the range runs from the lowest to the highest value, and is null for no rows", () => {
  const withValue = (value: number): HistoryRow => ({ ...row("m"), value });
  assert.deepEqual(valueRange([withValue(3), withValue(1), withValue(2)]), { min: 1, max: 3 });
  assert.equal(valueRange([]), null);
});

test("a bar is scaled across the range, and a flat range gets a half-length bar", () => {
  assert.equal(barPercent(0, 0, 100), 0);
  assert.equal(barPercent(100, 0, 100), 100);
  assert.equal(barPercent(25, 0, 100), 25);
  assert.equal(barPercent(7, 7, 7), 50);
});

test("a bar stays within 0 to 100, and a value that is not finite is refused", () => {
  assert.equal(barPercent(150, 0, 100), 100);
  assert.throws(() => barPercent(Number.NaN, 0, 100), RangeError);
});
