import { test } from "node:test";
import assert from "node:assert/strict";
import { ingestSummaries } from "./ingest.js";

const summary = {
  v: 1,
  tenant_id: "tenant-a",
  site_id: "site-1",
  machine_id: "site-1-m000",
  metric: "metric.00",
  window_start_ms: 0,
  window_ms: 60_000,
  count: 6,
  bad_count: 0,
  min: 10,
  max: 30,
  mean: 20,
};

const batch = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    v: 1,
    tenant_id: "tenant-a",
    site_id: "site-1",
    batch_id: "site-1-0001",
    sent_at_ms: 60_000,
    summaries: [summary],
    ...overrides,
  });

const SUBJECT = "monitor.tenant-a.site-1.samples";

test("accepts a batch whose tenant and site match the subject", () => {
  const result = ingestSummaries(SUBJECT, batch());
  assert.equal(result.ok, true);
});

test("rejects a body that is not JSON", () => {
  const result = ingestSummaries(SUBJECT, "{not json");
  assert.equal(result.ok, false);
});

test("rejects a body that does not match the contract", () => {
  const result = ingestSummaries(SUBJECT, batch({ summaries: [{ ...summary, count: -1 }] }));
  assert.equal(result.ok, false);
});

test("rejects a payload claiming another tenant than the subject (R5)", () => {
  const result = ingestSummaries(SUBJECT, batch({ tenant_id: "tenant-b", summaries: [{ ...summary, tenant_id: "tenant-b" }] }));
  assert.equal(result.ok, false);
});

test("rejects a payload claiming another site than the subject", () => {
  const result = ingestSummaries(SUBJECT, batch({ site_id: "site-2", summaries: [{ ...summary, site_id: "site-2" }] }));
  assert.equal(result.ok, false);
});

test("rejects a subject that does not follow the monitor layout", () => {
  assert.equal(ingestSummaries("other.tenant-a.site-1.samples", batch()).ok, false);
  assert.equal(ingestSummaries("monitor.tenant-a.site-1", batch()).ok, false);
  assert.equal(ingestSummaries("monitor.tenant-a.site-1.extra.samples", batch()).ok, false);
});
