import { test } from "node:test";
import assert from "node:assert/strict";
import { SummaryBatch, type Sample } from "@monitor/contracts";
import { MemoryOutbox } from "./outbox.js";
import { queueSummaries, type QueueOptions } from "./site-runner.js";
import type { Envelope } from "./transport.js";

const sample = (overrides: Partial<Sample> = {}): Sample => ({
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
});

const options: QueueOptions = {
  siteId: "site-1",
  windowMs: 60_000,
  batchIdPrefix: "site-1-run",
  sentAtMs: 60_000,
};

function drainAll(outbox: MemoryOutbox<Envelope>): Envelope[] {
  return outbox.peek(1000).map((item) => item.payload);
}

test("queues one envelope per batch, and each body is a valid summary batch", () => {
  const outbox = new MemoryOutbox<Envelope>();
  const queued = queueSummaries([sample({ value: 1 }), sample({ value: 3, event_time_ms: 1_000 })], options, outbox);
  assert.equal(queued, 1);
  const [envelope] = drainAll(outbox);
  assert.ok(envelope);
  assert.equal(envelope.tenant_id, "tenant-a");
  assert.equal(envelope.site_id, "site-1");
  assert.equal(SummaryBatch.safeParse(JSON.parse(envelope.body)).success, true);
});

test("groups samples by tenant, so each batch belongs to one tenant (R5)", () => {
  const outbox = new MemoryOutbox<Envelope>();
  const queued = queueSummaries(
    [sample(), sample({ tenant_id: "tenant-b" })],
    options,
    outbox,
  );
  assert.equal(queued, 2);
  const tenants = drainAll(outbox).map((e) => e.tenant_id).sort();
  assert.deepEqual(tenants, ["tenant-a", "tenant-b"]);
});

test("refuses samples from another site", () => {
  const outbox = new MemoryOutbox<Envelope>();
  assert.throws(() => queueSummaries([sample({ site_id: "site-2" })], options, outbox));
  assert.equal(outbox.size(), 0);
});

test("queues nothing for no samples", () => {
  const outbox = new MemoryOutbox<Envelope>();
  assert.equal(queueSummaries([], options, outbox), 0);
  assert.equal(outbox.size(), 0);
});
