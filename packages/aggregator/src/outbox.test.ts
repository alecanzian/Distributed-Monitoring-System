import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryOutbox, flush } from "./outbox.js";

test("publishes queued items in order and empties the outbox", async () => {
  const outbox = new MemoryOutbox<string>();
  outbox.push("a");
  outbox.push("b");
  outbox.push("c");

  const published: string[] = [];
  const result = await flush(outbox, async (p) => {
    published.push(p);
  });

  assert.deepEqual(published, ["a", "b", "c"]);
  assert.deepEqual(result, { sent: 3, pending: 0 });
});

test("stops at the first failure and keeps the rest queued", async () => {
  const outbox = new MemoryOutbox<string>();
  outbox.push("a");
  outbox.push("b");
  outbox.push("c");

  const published: string[] = [];
  const result = await flush(outbox, async (p) => {
    if (p === "b") throw new Error("link down");
    published.push(p);
  });

  assert.deepEqual(published, ["a"]);
  assert.equal(result.sent, 1);
  assert.equal(result.pending, 2);
  assert.ok(result.error instanceof Error);
});

test("a later flush resumes where the failed one stopped, without duplicates", async () => {
  const outbox = new MemoryOutbox<string>();
  outbox.push("a");
  outbox.push("b");
  outbox.push("c");

  await flush(outbox, async (p) => {
    if (p === "b") throw new Error("link down");
  });

  const published: string[] = [];
  const result = await flush(outbox, async (p) => {
    published.push(p);
  });

  assert.deepEqual(published, ["b", "c"]);
  assert.deepEqual(result, { sent: 2, pending: 0 });
});

test("an item is not removed when its publish fails", async () => {
  const outbox = new MemoryOutbox<string>();
  outbox.push("only");

  await flush(outbox, async () => {
    throw new Error("down");
  });

  assert.equal(outbox.size(), 1);
  assert.equal(outbox.peek(10)[0]?.payload, "only");
});

test("flushing an empty outbox does nothing", async () => {
  const outbox = new MemoryOutbox<string>();
  let calls = 0;
  const result = await flush(outbox, async () => {
    calls += 1;
  });
  assert.equal(calls, 0);
  assert.deepEqual(result, { sent: 0, pending: 0 });
});

test("handles more items than one batch", async () => {
  const outbox = new MemoryOutbox<number>();
  for (let i = 0; i < 25; i++) outbox.push(i);

  const published: number[] = [];
  const result = await flush(
    outbox,
    async (p) => {
      published.push(p);
    },
    10,
  );

  assert.equal(published.length, 25);
  assert.deepEqual(published, Array.from({ length: 25 }, (_, i) => i));
  assert.deepEqual(result, { sent: 25, pending: 0 });
});
