import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_SUMMARIES_PER_BATCH, SummaryBatch, WindowSummary } from "./index.js";

const summary = {
  v: 1,
  tenant_id: "tenant-a",
  site_id: "site-1",
  machine_id: "site-1-m000",
  metric: "metric.00",
  window_start_ms: 0,
  window_ms: 60_000,
  count: 6,
  bad_count: 1,
  min: 10,
  max: 30,
  mean: 20,
} as const;

const batch = {
  v: 1,
  tenant_id: "tenant-a",
  site_id: "site-1",
  batch_id: "site-1-0001",
  sent_at_ms: 60_000,
  summaries: [summary],
} as const;

test("accepts a valid summary", () => {
  assert.equal(WindowSummary.safeParse(summary).success, true);
});

test("accepts a window where every sample is bad, with null statistics", () => {
  const allBad = { ...summary, count: 3, bad_count: 3, min: null, max: null, mean: null };
  assert.equal(WindowSummary.safeParse(allBad).success, true);
});

test("rejects statistics missing for a window that has good samples", () => {
  assert.equal(WindowSummary.safeParse({ ...summary, mean: null }).success, false);
});

test("rejects statistics present for a window with only bad samples", () => {
  const allBad = { ...summary, count: 3, bad_count: 3 };
  assert.equal(WindowSummary.safeParse(allBad).success, false);
});

test("rejects bad_count greater than count", () => {
  assert.equal(WindowSummary.safeParse({ ...summary, bad_count: 7 }).success, false);
});

test("rejects a non-positive window size", () => {
  assert.equal(WindowSummary.safeParse({ ...summary, window_ms: 0 }).success, false);
});

test("accepts a valid summary batch", () => {
  assert.equal(SummaryBatch.safeParse(batch).success, true);
});

test("rejects a summary batch containing a summary from another tenant (R5)", () => {
  const foreign = { ...summary, tenant_id: "tenant-b" };
  assert.equal(SummaryBatch.safeParse({ ...batch, summaries: [summary, foreign] }).success, false);
});

test("rejects a summary batch over the size limit", () => {
  const summaries = Array.from({ length: MAX_SUMMARIES_PER_BATCH + 1 }, () => summary);
  assert.equal(SummaryBatch.safeParse({ ...batch, summaries }).success, false);
});
