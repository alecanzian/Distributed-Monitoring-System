import { test } from "node:test";
import assert from "node:assert/strict";
import type { SummaryBatch } from "@monitor/contracts";
import { fireAlertsForBatch } from "./alert-pipeline.js";
import type { Queryable } from "./store.js";

const RULE_ID = "5d3c8a2e-9b1f-4c7d-8e6a-0f1b2c3d4e5f";

function batchWith(mean: number | null, windowMs = 60_000): SummaryBatch {
  return {
    v: 1,
    tenant_id: "tenant-a",
    site_id: "site-1",
    batch_id: "site-1-0001",
    sent_at_ms: 60_000,
    summaries: [
      {
        v: 1,
        tenant_id: "tenant-a",
        site_id: "site-1",
        machine_id: "m1",
        metric: "cpu.load",
        window_start_ms: 0,
        window_ms: windowMs,
        count: 2,
        bad_count: 0,
        min: 0.9,
        max: 1,
        mean,
      },
    ],
  } as SummaryBatch;
}

function fakeDb(rules: Record<string, unknown>[]) {
  const calls: { text: string; values: unknown[] }[] = [];
  const db: Queryable = {
    async query(text, values) {
      calls.push({ text, values });
      if (text.startsWith("SELECT rule_id")) return { rows: rules };
      return { rowCount: 1 };
    },
  };
  return { db, calls };
}

const rule = { rule_id: RULE_ID, metric: "cpu.load", comparator: ">", threshold: 0.9 };

test("a one-minute window over the threshold stores one alert for the batch's tenant", async () => {
  const { db, calls } = fakeDb([rule]);
  assert.equal(await fireAlertsForBatch(db, batchWith(0.95)), 1);
  const insert = calls.find((call) => call.text.startsWith("INSERT INTO alerts"));
  assert.ok(insert);
  assert.equal(insert.values[0], "tenant-a");
  assert.equal(insert.values[1], RULE_ID);
});

test("a window under the threshold stores nothing", async () => {
  const { db, calls } = fakeDb([rule]);
  assert.equal(await fireAlertsForBatch(db, batchWith(0.5)), 0);
  assert.equal(calls.some((call) => call.text.startsWith("INSERT")), false);
});

test("a tenant with no rules does no alert work beyond reading them", async () => {
  const { db, calls } = fakeDb([]);
  assert.equal(await fireAlertsForBatch(db, batchWith(0.95)), 0);
  assert.equal(calls.length, 1);
});

test("windows that are not one minute long are not evaluated, so no rules are read", async () => {
  const { db, calls } = fakeDb([rule]);
  assert.equal(await fireAlertsForBatch(db, batchWith(0.95, 300_000)), 0);
  assert.equal(calls.length, 0);
});

test("a window with no good data never fires", async () => {
  const { db, calls } = fakeDb([rule]);
  assert.equal(await fireAlertsForBatch(db, batchWith(null)), 0);
  assert.equal(calls.some((call) => call.text.startsWith("INSERT")), false);
});

test("a stored rule that fails the checks is skipped, and the others still fire", async () => {
  const bad = { rule_id: "x", metric: "cpu.load", comparator: "=", threshold: 0.9 };
  const { db } = fakeDb([bad, rule]);
  assert.equal(await fireAlertsForBatch(db, batchWith(0.95)), 1);
});

test("the insert skips a window that was already stored, so a replayed batch adds nothing", async () => {
  const { db, calls } = fakeDb([rule]);
  await fireAlertsForBatch(db, batchWith(0.95));
  const insert = calls.find((call) => call.text.startsWith("INSERT INTO alerts"));
  assert.match(insert?.text ?? "", /ON CONFLICT \(rule_id, machine_id, window_start\) DO NOTHING$/);
});
