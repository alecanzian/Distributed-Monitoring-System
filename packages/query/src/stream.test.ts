import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createQueryServer, type RowSource } from "./server.js";

type Call = { text: string; values: unknown[] };

/** Returns the queued batches one per call, then nothing, and records every query. */
function fakeSource(batches: Record<string, unknown>[][], calls: Call[]): RowSource {
  let index = 0;
  return {
    rows: async (text, values) => {
      calls.push({ text, values });
      return batches[index++] ?? [];
    },
  };
}

const failingSource: RowSource = {
  rows: async () => {
    throw new Error("connection to db-internal-host refused");
  },
};

async function withServer(
  resolveTenant: (req: unknown) => string | null,
  source: RowSource,
  run: (base: string) => Promise<void>,
) {
  const server = createQueryServer({
    source,
    resolveTenant: resolveTenant as never,
    heartbeatMs: 20,
    pollMs: 10,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/** Reads the stream until the text satisfies the check, or fails after three seconds. */
async function readUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  done: (text: string) => boolean,
): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + 3000;
  while (!done(text)) {
    if (Date.now() > deadline) throw new Error(`stream did not reach the expected state; got: ${text}`);
    const { value, done: finished } = await reader.read();
    if (finished) break;
    text += decoder.decode(value, { stream: true });
  }
  return text;
}

const countSummaries = (text: string) => (text.match(/event: summary/g) ?? []).length;

const rowA = {
  metric: "cpu",
  window_start: "2026-12-16T18:00:00.000Z",
  mean: 10,
  cursor: "2026-12-16 18:00:01.000001+00",
};
const rowB = {
  metric: "mem",
  window_start: "2026-12-16T18:00:00.000Z",
  mean: 20,
  cursor: "2026-12-16 18:00:02.000002+00",
};

test("a stream request without a token gets 401 and no stream", async () => {
  await withServer(() => null, fakeSource([], []), async (base) => {
    const res = await fetch(`${base}/stream?machine=site-1-m001`);
    assert.equal(res.status, 401);
    assert.doesNotMatch(res.headers.get("content-type") ?? "", /event-stream/);
    await res.body?.cancel();
  });
});

test("an authenticated stream opens and sends a heartbeat first", async () => {
  await withServer(() => "tenant-a", fakeSource([], []), async (base) => {
    const res = await fetch(`${base}/stream?machine=site-1-m001`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
    const reader = res.body!.getReader();
    const first = await reader.read();
    assert.equal(new TextDecoder().decode(first.value), ": keep-alive\n\n");
    await reader.cancel();
  });
});

test("a stream without a machine is refused with 400", async () => {
  await withServer(() => "tenant-a", fakeSource([], []), async (base) => {
    const res = await fetch(`${base}/stream`);
    assert.equal(res.status, 400);
    await res.body?.cancel();
  });
});

test("each stored summary is sent once, and the cursor moves past it", async () => {
  const calls: Call[] = [];
  await withServer(() => "tenant-a", fakeSource([[rowA, rowB]], calls), async (base) => {
    const res = await fetch(`${base}/stream?machine=site-1-m001`);
    const reader = res.body!.getReader();
    const text = await readUntil(reader, (t) => countSummaries(t) >= 2);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await reader.cancel();

    assert.equal(countSummaries(text), 2);
    assert.match(text, /"metric":"cpu"/);
    assert.match(text, /"metric":"mem"/);
    assert.doesNotMatch(text, /"cursor"/, "the cursor is internal and not sent to the browser");

    const later = calls[calls.length - 1];
    assert.equal(later?.values[0], "tenant-a");
    assert.equal(later?.values[1], "site-1-m001");
    assert.equal(later?.values[2], rowB.cursor, "polling resumes after the last row sent");
  });
});

test("a failing query ends the stream with a generic error, without internal details", async () => {
  await withServer(() => "tenant-a", failingSource, async (base) => {
    const res = await fetch(`${base}/stream?machine=site-1-m001`);
    const reader = res.body!.getReader();
    const text = await readUntil(reader, (t) => t.includes("event: error"));
    assert.match(text, /event: error/);
    assert.doesNotMatch(text, /db-internal-host/);
    await reader.cancel().catch(() => undefined);
  });
});
