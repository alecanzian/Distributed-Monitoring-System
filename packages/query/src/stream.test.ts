import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createQueryServer, type RowSource } from "./server.js";

/** A source that fails the test if the stream route ever runs a query. */
const noQueries: RowSource = {
  rows: async () => {
    throw new Error("the stream route must not query the database in this commit");
  },
};

async function withServer(resolveTenant: (req: unknown) => string | null, run: (base: string) => Promise<void>) {
  const server = createQueryServer({
    source: noQueries,
    resolveTenant: resolveTenant as never,
    heartbeatMs: 20,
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

test("a stream request without a token gets 401 and no stream", async () => {
  await withServer(
    () => null,
    async (base) => {
      const res = await fetch(`${base}/stream?machine=site-1-m001`);
      assert.equal(res.status, 401);
      assert.doesNotMatch(res.headers.get("content-type") ?? "", /event-stream/);
      await res.body?.cancel();
    },
  );
});

test("an authenticated stream opens and sends a heartbeat first", async () => {
  await withServer(
    () => "tenant-a",
    async (base) => {
      const res = await fetch(`${base}/stream?machine=site-1-m001`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
      const reader = res.body!.getReader();
      const first = await reader.read();
      assert.equal(new TextDecoder().decode(first.value), ": keep-alive\n\n");
      await reader.cancel();
    },
  );
});

test("a stream without a machine is refused with 400", async () => {
  await withServer(
    () => "tenant-a",
    async (base) => {
      const res = await fetch(`${base}/stream`);
      assert.equal(res.status, 400);
      await res.body?.cancel();
    },
  );
});
