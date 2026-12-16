import { test } from "node:test";
import assert from "node:assert/strict";
import { Batch, MAX_SAMPLES_PER_BATCH } from "@monitor/contracts";
import { generateBatches, mulberry32, type FleetOptions } from "./fleet.js";

const options: FleetOptions = {
  tenantId: "tenant-a",
  siteId: "site-1",
  machines: 3,
  metrics: 50,
  intervalMs: 10_000,
  seed: 42,
};

test("the PRNG is deterministic for a given seed", () => {
  const a = mulberry32(7);
  const b = mulberry32(7);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});

test("every generated batch satisfies the wire contract", () => {
  for (const batch of generateBatches(options, 3)) {
    assert.equal(Batch.safeParse(batch).success, true);
  }
});

test("produces machines x metrics samples per tick", () => {
  let total = 0;
  for (const batch of generateBatches(options, 4)) total += batch.samples.length;
  assert.equal(total, options.machines * options.metrics * 4);
});

test("same options produce identical output", () => {
  const first = JSON.stringify([...generateBatches(options, 2)]);
  const second = JSON.stringify([...generateBatches(options, 2)]);
  assert.equal(first, second);
});

test("splits a full tenant round into batches within the size limit", () => {
  const fullTenant: FleetOptions = { ...options, machines: 200 };
  const batches = [...generateBatches(fullTenant, 1)];
  assert.ok(batches.length > 1);
  for (const batch of batches) {
    assert.ok(batch.samples.length <= MAX_SAMPLES_PER_BATCH);
  }
});

test("batch ids are unique", () => {
  const ids = [...generateBatches(options, 5)].map((b) => b.batch_id);
  assert.equal(new Set(ids).size, ids.length);
});
