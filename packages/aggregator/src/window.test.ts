import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sample } from "@monitor/contracts";
import { summarize } from "./window.js";

function sample(overrides: Partial<Sample> = {}): Sample {
  return {
    v: 1,
    tenant_id: "tenant-a",
    site_id: "site-1",
    machine_id: "site-1-m000",
    machine_type: "linux-server",
    metric: "metric.00",
    value: 10,
    quality: "good",
    event_time_ms: 0,
    seq: 0,
    ...overrides,
  };
}

const MINUTE = 60_000;

test("summarizes one window with count, min, max and mean", () => {
  const input = [
    sample({ value: 10, event_time_ms: 0 }),
    sample({ value: 20, event_time_ms: 10_000 }),
    sample({ value: 30, event_time_ms: 20_000 }),
  ];
  const [summary] = summarize(input, MINUTE);
  assert.ok(summary);
  assert.equal(summary.count, 3);
  assert.equal(summary.min, 10);
  assert.equal(summary.max, 30);
  assert.equal(summary.mean, 20);
  assert.equal(summary.bad_count, 0);
});

test("bad samples are counted but excluded from the statistics", () => {
  const input = [
    sample({ value: 10, event_time_ms: 0 }),
    sample({ value: 9999, quality: "bad", event_time_ms: 1_000 }),
  ];
  const [summary] = summarize(input, MINUTE);
  assert.ok(summary);
  assert.equal(summary.count, 2);
  assert.equal(summary.bad_count, 1);
  assert.equal(summary.max, 10);
  assert.equal(summary.mean, 10);
});

test("a window containing only bad samples has null statistics", () => {
  const [summary] = summarize([sample({ quality: "bad" })], MINUTE);
  assert.ok(summary);
  assert.equal(summary.min, null);
  assert.equal(summary.max, null);
  assert.equal(summary.mean, null);
});

test("a sample exactly on a boundary belongs to the window that starts there", () => {
  const input = [
    sample({ event_time_ms: MINUTE - 1 }),
    sample({ event_time_ms: MINUTE }),
  ];
  const summaries = summarize(input, MINUTE);
  assert.equal(summaries.length, 2);
  assert.equal(summaries[0]?.window_start_ms, 0);
  assert.equal(summaries[1]?.window_start_ms, MINUTE);
});

test("keeps machines, metrics and tenants separate", () => {
  const input = [
    sample({ machine_id: "m1", metric: "a" }),
    sample({ machine_id: "m1", metric: "b" }),
    sample({ machine_id: "m2", metric: "a" }),
    sample({ tenant_id: "tenant-b", machine_id: "m1", metric: "a" }),
  ];
  assert.equal(summarize(input, MINUTE).length, 4);
});

test("returns an empty list for no samples", () => {
  assert.deepEqual(summarize([], MINUTE), []);
});

test("output order does not depend on input order", () => {
  const a = sample({ machine_id: "m1", event_time_ms: 0 });
  const b = sample({ machine_id: "m2", event_time_ms: 0 });
  const forward = summarize([a, b], MINUTE);
  const backward = summarize([b, a], MINUTE);
  assert.deepEqual(forward, backward);
});

test("rejects a window size that is not a positive integer", () => {
  assert.throws(() => summarize([], 0), RangeError);
  assert.throws(() => summarize([], -5), RangeError);
  assert.throws(() => summarize([], 1.5), RangeError);
});
