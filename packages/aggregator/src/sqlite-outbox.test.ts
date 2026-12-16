import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteOutbox } from "./sqlite-outbox.js";
import { flush } from "./outbox.js";

async function withDb(run: (path: string) => void | Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "outbox-"));
  try {
    await run(join(dir, "outbox.db"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("keeps items in insertion order", async () => {
  await withDb((path) => {
    const outbox = new SqliteOutbox<string>(path);
    outbox.push("a");
    outbox.push("b");
    outbox.push("c");
    assert.deepEqual(outbox.peek(10).map((i) => i.payload), ["a", "b", "c"]);
    outbox.close();
  });
});

test("items survive closing and reopening the file", async () => {
  await withDb((path) => {
    const first = new SqliteOutbox<{ metric: string; value: number }>(path);
    first.push({ metric: "cpu", value: 42 });
    first.push({ metric: "mem", value: 7 });
    first.close();

    const second = new SqliteOutbox<{ metric: string; value: number }>(path);
    assert.equal(second.size(), 2);
    assert.deepEqual(second.peek(10).map((i) => i.payload), [
      { metric: "cpu", value: 42 },
      { metric: "mem", value: 7 },
    ]);
    second.close();
  });
});

test("ids keep increasing after a restart, so order is never reused", async () => {
  await withDb((path) => {
    const first = new SqliteOutbox<string>(path);
    const lastBefore = first.push("a");
    first.ack(lastBefore);
    first.close();

    const second = new SqliteOutbox<string>(path);
    const next = second.push("b");
    assert.ok(next > lastBefore);
    second.close();
  });
});

test("ack removes only the acknowledged item", async () => {
  await withDb((path) => {
    const outbox = new SqliteOutbox<string>(path);
    const a = outbox.push("a");
    outbox.push("b");
    outbox.ack(a);
    assert.deepEqual(outbox.peek(10).map((i) => i.payload), ["b"]);
    outbox.close();
  });
});

test("flush against the disk outbox resumes after a failure and a restart", async () => {
  await withDb(async (path) => {
    const first = new SqliteOutbox<string>(path);
    first.push("a");
    first.push("b");
    first.push("c");
    await flush(first, async (p) => {
      if (p === "b") throw new Error("link down");
    });
    first.close();

    const second = new SqliteOutbox<string>(path);
    const published: string[] = [];
    const result = await flush(second, async (p) => {
      published.push(p);
    });
    assert.deepEqual(published, ["b", "c"]);
    assert.deepEqual(result, { sent: 2, pending: 0 });
    second.close();
  });
});
