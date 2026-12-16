import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLiveEvent, parseSummary, sortedLive, type LiveValues } from "./live-view.js";

const summary = (metric: string, windowStart: string, mean: number | null = 1) => ({
  metric,
  window_start: windowStart,
  mean,
  sample_count: 60,
});

test("reads a summary with the expected shape", () => {
  assert.deepEqual(parseSummary(summary("cpu", "2026-12-16T18:00:00.000Z", 42)), {
    metric: "cpu",
    windowStart: "2026-12-16T18:00:00.000Z",
    mean: 42,
    sampleCount: 60,
  });
});

test("refuses events that are not summaries", () => {
  assert.equal(parseSummary(null), null);
  assert.equal(parseSummary("cpu"), null);
  assert.equal(parseSummary({ window_start: "2026-12-16T18:00:00.000Z", mean: 1, sample_count: 1 }), null);
  assert.equal(parseSummary({ metric: "cpu", window_start: "not a time", mean: 1, sample_count: 1 }), null);
  assert.equal(parseSummary({ metric: "cpu", window_start: "2026-12-16T18:00:00.000Z", mean: "1", sample_count: 1 }), null);
});

test("keeps a null mean, for a window where every sample was bad", () => {
  const value = parseSummary(summary("cpu", "2026-12-16T18:00:00.000Z", null));
  assert.equal(value?.mean, null);
});

test("adds a metric the view has not seen", () => {
  const values = applyLiveEvent({}, summary("cpu", "2026-12-16T18:00:00.000Z"));
  assert.deepEqual(Object.keys(values), ["cpu"]);
});

test("a newer window replaces the value for its metric", () => {
  const first = applyLiveEvent({}, summary("cpu", "2026-12-16T18:00:00.000Z", 1));
  const second = applyLiveEvent(first, summary("cpu", "2026-12-16T18:01:00.000Z", 2));
  assert.equal(second.cpu?.mean, 2);
});

test("an older or repeated window never replaces a newer one", () => {
  const latest = applyLiveEvent({}, summary("cpu", "2026-12-16T18:01:00.000Z", 2));
  assert.equal(applyLiveEvent(latest, summary("cpu", "2026-12-16T18:00:00.000Z", 1)), latest);
  assert.equal(applyLiveEvent(latest, summary("cpu", "2026-12-16T18:01:00.000Z", 9)), latest);
});

test("does not change the view it was given", () => {
  const before: LiveValues = {};
  applyLiveEvent(before, summary("cpu", "2026-12-16T18:00:00.000Z"));
  assert.deepEqual(before, {});
});

test("ignores a malformed event and returns the same view", () => {
  const latest = applyLiveEvent({}, summary("cpu", "2026-12-16T18:00:00.000Z"));
  assert.equal(applyLiveEvent(latest, { metric: "" }), latest);
});

test("sorts the view by metric name", () => {
  let values: LiveValues = {};
  values = applyLiveEvent(values, summary("mem", "2026-12-16T18:00:00.000Z"));
  values = applyLiveEvent(values, summary("cpu", "2026-12-16T18:00:00.000Z"));
  assert.deepEqual(
    sortedLive(values).map((value) => value.metric),
    ["cpu", "mem"],
  );
});
