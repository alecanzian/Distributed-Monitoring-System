import { test } from "node:test";
import assert from "node:assert/strict";
import type { SummaryBatch } from "@monitor/contracts";
import { buildSummaryInsert, storeSummaries, type Queryable } from "./store.js";

const summary = (machine: string) => ({
  v: 1 as const,
  tenant_id: "tenant-a",
  site_id: "site-1",
  machine_id: machine,
  metric: "metric.00",
  window_start_ms: 60_000,
  window_ms: 60_000,
  count: 6,
  bad_count: 1,
  min: 10,
  max: 30,
  mean: 20,
});

const batch: SummaryBatch = {
  v: 1,
  tenant_id: "tenant-a",
  site_id: "site-1",
  batch_id: "site-1-0001",
  sent_at_ms: 120_000,
  summaries: [summary("m1"), summary("m2")],
};

test("builds one placeholder group per summary, with 12 columns each", () => {
  const { text, values } = buildSummaryInsert(batch);
  assert.equal(values.length, 24);
  assert.match(text, /\(\$1, \$2, \$3, \$4, \$5, \$6, \$7, \$8, \$9, \$10, \$11, \$12\), \(\$13, /);
});

test("binds values as parameters, not inside the SQL text", () => {
  const { text, values } = buildSummaryInsert(batch);
  assert.equal(text.includes("tenant-a"), false);
  assert.equal(values[0], "tenant-a");
  assert.equal(values[2], "m1");
  assert.equal(values[12 + 2], "m2");
});

test("stores the window start as an ISO timestamp", () => {
  const { values } = buildSummaryInsert(batch);
  assert.equal(values[4], "1970-01-01T00:01:00.000Z");
});

test("skips summaries that are already stored", () => {
  const { text } = buildSummaryInsert(batch);
  assert.match(text, /ON CONFLICT \(tenant_id, machine_id, metric, window_ms, window_start\) DO NOTHING$/);
});

test("storeSummaries sends the statement once with the bound values", async () => {
  const calls: Array<{ text: string; values: unknown[] }> = [];
  const db: Queryable = {
    async query(text, values) {
      calls.push({ text, values });
      return undefined;
    },
  };
  await storeSummaries(db, batch);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.values.length, 24);
});
