import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_SUMMARIES_PER_BATCH, SummaryBatch } from "@monitor/contracts";
import { toSummaryBatches } from "./summary-batch.js";
import type { WindowSummary } from "./window.js";

const summary = (machine: string, overrides: Partial<WindowSummary> = {}): WindowSummary => ({
  tenant_id: "tenant-a",
  site_id: "site-1",
  machine_id: machine,
  metric: "metric.00",
  window_start_ms: 0,
  window_ms: 60_000,
  count: 6,
  bad_count: 1,
  min: 10,
  max: 30,
  mean: 20,
  ...overrides,
});

const base = { tenantId: "tenant-a", siteId: "site-1", batchId: "site-1-1", sentAtMs: 60_000 };

test("wraps summaries into a batch the contract accepts", () => {
  const [batch] = toSummaryBatches({ ...base, summaries: [summary("m1")] });
  assert.ok(batch);
  assert.equal(SummaryBatch.safeParse(batch).success, true);
  assert.equal(batch.summaries[0]?.v, 1);
  assert.equal(batch.batch_id, "site-1-1-0");
});

test("splits a large set into batches within the size limit", () => {
  const many = Array.from({ length: MAX_SUMMARIES_PER_BATCH + 5 }, (_, i) => summary(`m${i}`));
  const batches = toSummaryBatches({ ...base, summaries: many });
  assert.equal(batches.length, 2);
  assert.equal(batches[0]?.summaries.length, MAX_SUMMARIES_PER_BATCH);
  assert.equal(batches[1]?.summaries.length, 5);
});

test("gives each batch a distinct id", () => {
  const many = Array.from({ length: MAX_SUMMARIES_PER_BATCH + 1 }, (_, i) => summary(`m${i}`));
  const ids = toSummaryBatches({ ...base, summaries: many }).map((b) => b.batch_id);
  assert.equal(new Set(ids).size, ids.length);
});

test("throws for a summary the contract rejects, so nothing invalid is sent", () => {
  const broken = summary("m1", { bad_count: 99 });
  assert.throws(() => toSummaryBatches({ ...base, summaries: [broken] }));
});

test("returns no batches for no summaries", () => {
  assert.deepEqual(toSummaryBatches({ ...base, summaries: [] }), []);
});
