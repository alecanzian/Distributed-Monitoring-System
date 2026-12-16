import { test } from "node:test";
import assert from "node:assert/strict";
import type { SummaryBatch } from "@monitor/contracts";
import { PgStore } from "./pg-store.js";
import { storeSummaries } from "./store.js";

// Runs only when a TimescaleDB with migrations 001 to 003 applied is reachable, for example:
//   DATABASE_URL=postgresql://monitor:monitor-dev@localhost:5432/monitor npm test
const url = process.env.DATABASE_URL;
const TENANT = `test-${Date.now()}`;

const batch = (batchId: string): SummaryBatch => ({
  v: 1,
  tenant_id: TENANT,
  site_id: "site-1",
  batch_id: batchId,
  sent_at_ms: 120_000,
  summaries: [
    {
      v: 1,
      tenant_id: TENANT,
      site_id: "site-1",
      machine_id: "m1",
      metric: "metric.00",
      window_start_ms: 60_000,
      window_ms: 60_000,
      count: 6,
      bad_count: 1,
      min: 10,
      max: 30,
      mean: 20,
    },
  ],
});

test("stores summaries and ignores a replay of the same window", { skip: !url }, async () => {
  const store = PgStore.fromUrl(url as string);
  try {
    await storeSummaries(store, batch("first"));
    assert.equal(await store.countSummaries(TENANT), 1);

    await storeSummaries(store, batch("replay"));
    assert.equal(await store.countSummaries(TENANT), 1);
  } finally {
    await store.close();
  }
});
