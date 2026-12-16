import { test } from "node:test";
import assert from "node:assert/strict";
import { Batch, MAX_SAMPLES_PER_BATCH, Sample } from "./index.js";

const validSample = {
  v: 1,
  tenant_id: "tenant-a",
  site_id: "site-1",
  machine_id: "site-1-m000",
  machine_type: "linux-server",
  metric: "cpu.usage",
  value: 42.5,
  quality: "good",
  event_time_ms: 1_700_000_000_000,
  seq: 7,
} as const;

const validBatch = {
  v: 1,
  tenant_id: "tenant-a",
  site_id: "site-1",
  batch_id: "site-1-0001",
  sent_at_ms: 1_700_000_000_500,
  samples: [validSample],
} as const;

test("accepts a valid sample", () => {
  assert.equal(Sample.safeParse(validSample).success, true);
});

test("rejects a non-finite value", () => {
  assert.equal(Sample.safeParse({ ...validSample, value: Number.NaN }).success, false);
  assert.equal(Sample.safeParse({ ...validSample, value: Number.POSITIVE_INFINITY }).success, false);
});

test("rejects an unknown quality flag", () => {
  assert.equal(Sample.safeParse({ ...validSample, quality: "maybe" }).success, false);
});

test("rejects a sample with a different schema version", () => {
  assert.equal(Sample.safeParse({ ...validSample, v: 2 }).success, false);
});

test("accepts a valid batch", () => {
  assert.equal(Batch.safeParse(validBatch).success, true);
});

test("rejects a batch containing a sample from another tenant (R5)", () => {
  const foreign = { ...validSample, tenant_id: "tenant-b" };
  const result = Batch.safeParse({ ...validBatch, samples: [validSample, foreign] });
  assert.equal(result.success, false);
});

test("rejects a batch containing a sample from another site", () => {
  const foreign = { ...validSample, site_id: "site-2" };
  assert.equal(Batch.safeParse({ ...validBatch, samples: [foreign] }).success, false);
});

test("rejects a batch over the size limit", () => {
  const samples = Array.from({ length: MAX_SAMPLES_PER_BATCH + 1 }, () => validSample);
  assert.equal(Batch.safeParse({ ...validBatch, samples }).success, false);
});

test("rejects an empty batch", () => {
  assert.equal(Batch.safeParse({ ...validBatch, samples: [] }).success, false);
});
