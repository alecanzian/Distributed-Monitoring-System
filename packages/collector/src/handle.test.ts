import { test } from "node:test";
import assert from "node:assert/strict";
import { handleMessage, type IncomingMessage } from "./handle.js";
import type { Queryable } from "./store.js";

const SUBJECT = "monitor.tenant-a.site-1.samples";

const validBody = JSON.stringify({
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
      metric: "metric.00",
      window_start_ms: 0,
      window_ms: 60_000,
      count: 2,
      bad_count: 0,
      min: 1,
      max: 2,
      mean: 1.5,
    },
  ],
});

function fakeMessage(subject: string, body: string) {
  const settled: string[] = [];
  const msg: IncomingMessage = {
    subject,
    data: new TextEncoder().encode(body),
    ack: () => settled.push("ack"),
    nak: () => settled.push("nak"),
    term: () => settled.push("term"),
  };
  return { msg, settled };
}

function fakeDb(fail = false) {
  const calls: unknown[][] = [];
  const db: Queryable = {
    async query(_text, values) {
      if (fail) throw new Error("database unavailable");
      calls.push(values);
      return undefined;
    },
  };
  return { db, calls };
}

test("stores a valid message and acknowledges it", async () => {
  const { msg, settled } = fakeMessage(SUBJECT, validBody);
  const { db, calls } = fakeDb();
  assert.equal(await handleMessage(msg, db), "stored");
  assert.equal(calls.length, 1);
  assert.deepEqual(settled, ["ack"]);
});

test("terminates an invalid message without storing it", async () => {
  const { msg, settled } = fakeMessage(SUBJECT, "{not json");
  const { db, calls } = fakeDb();
  assert.equal(await handleMessage(msg, db), "rejected");
  assert.equal(calls.length, 0);
  assert.deepEqual(settled, ["term"]);
});

test("negatively acknowledges a valid message when storing fails, so it is redelivered", async () => {
  const { msg, settled } = fakeMessage(SUBJECT, validBody);
  const { db } = fakeDb(true);
  assert.equal(await handleMessage(msg, db), "retry");
  assert.deepEqual(settled, ["nak"]);
});

test("never acknowledges a message that was not stored", async () => {
  const { msg, settled } = fakeMessage(SUBJECT, validBody);
  const { db } = fakeDb(true);
  await handleMessage(msg, db);
  assert.equal(settled.includes("ack"), false);
});

test("the after-store step runs once the batch is stored, and the message is acknowledged after it", async () => {
  const { msg, settled } = fakeMessage(SUBJECT, validBody);
  const { db, calls } = fakeDb();
  const seen: string[] = [];
  const outcome = await handleMessage(msg, db, async (batch) => {
    seen.push(`${batch.batch_id}:stored-calls=${calls.length}`);
  });
  assert.equal(outcome, "stored");
  assert.deepEqual(seen, ["site-1-0001:stored-calls=1"]);
  assert.deepEqual(settled, ["ack"]);
});

test("a failing after-store step leaves the message unacknowledged, so it is redelivered", async () => {
  const { msg, settled } = fakeMessage(SUBJECT, validBody);
  const { db } = fakeDb();
  const outcome = await handleMessage(msg, db, async () => {
    throw new Error("rule read failed");
  });
  assert.equal(outcome, "retry");
  assert.deepEqual(settled, ["nak"]);
});
