import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { MAX_HISTORY_MS } from "./history.js";
import { createQueryServer, type RowSource, type ServerOptions } from "./server.js";

function fakeSource(rows: Record<string, unknown>[] = [{ metric: "metric.00", value: 1 }]) {
  const calls: Array<{ text: string; values: unknown[] }> = [];
  const source: RowSource = {
    async rows(text, values) {
      calls.push({ text, values });
      return rows;
    },
  };
  return { source, calls };
}

async function withServer(options: ServerOptions, run: (base: string) => Promise<void>): Promise<void> {
  const server = createQueryServer(options);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const authenticated = () => "tenant-a";
const anonymous = () => null;

test("health endpoint answers without authentication", async () => {
  const { source } = fakeSource();
  await withServer({ source, resolveTenant: anonymous }, async (base) => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.status, 200);
  });
});

test("history requires an authenticated tenant", async () => {
  const { source, calls } = fakeSource();
  await withServer({ source, resolveTenant: anonymous }, async (base) => {
    const res = await fetch(`${base}/history?machine=m1&from=0&to=60000`);
    assert.equal(res.status, 401);
  });
  assert.equal(calls.length, 0);
});

test("the tenant comes from the resolver, not from the request", async () => {
  const { source, calls } = fakeSource();
  await withServer({ source, resolveTenant: authenticated }, async (base) => {
    const res = await fetch(`${base}/history?tenant=tenant-b&machine=m1&from=0&to=60000`);
    assert.equal(res.status, 200);
  });
  assert.equal(calls[0]?.values[0], "tenant-a");
});

test("returns the rows the source produced", async () => {
  const { source } = fakeSource([{ metric: "metric.00", value: 42 }]);
  await withServer({ source, resolveTenant: authenticated }, async (base) => {
    const res = await fetch(`${base}/history?machine=m1&from=0&to=60000`);
    assert.deepEqual(await res.json(), { rows: [{ metric: "metric.00", value: 42 }] });
  });
});

test("rejects a window longer than six hours with 400", async () => {
  const { source, calls } = fakeSource();
  await withServer({ source, resolveTenant: authenticated }, async (base) => {
    const res = await fetch(`${base}/history?machine=m1&from=0&to=${MAX_HISTORY_MS + 1}`);
    assert.equal(res.status, 400);
  });
  assert.equal(calls.length, 0);
});

test("rejects a missing machine or a non-numeric time with 400", async () => {
  const { source } = fakeSource();
  await withServer({ source, resolveTenant: authenticated }, async (base) => {
    assert.equal((await fetch(`${base}/history?from=0&to=60000`)).status, 400);
    assert.equal((await fetch(`${base}/history?machine=m1&from=abc&to=60000`)).status, 400);
  });
});

test("unknown paths and other methods are refused", async () => {
  const { source } = fakeSource();
  await withServer({ source, resolveTenant: authenticated }, async (base) => {
    assert.equal((await fetch(`${base}/nope`)).status, 404);
    assert.equal((await fetch(`${base}/history?machine=m1&from=0&to=60000`, { method: "POST" })).status, 405);
  });
});

test("a database failure returns 500 without exposing details", async () => {
  const failing: RowSource = {
    async rows() {
      throw new Error("password authentication failed for user monitor");
    },
  };
  await withServer({ source: failing, resolveTenant: authenticated }, async (base) => {
    const res = await fetch(`${base}/history?machine=m1&from=0&to=60000`);
    assert.equal(res.status, 500);
    const body = await res.text();
    assert.equal(body.includes("password"), false);
  });
});

test("the machine drill-down uses the same tenant scoping", async () => {
  const { source, calls } = fakeSource([{ metric: "metric.00", value: 7 }]);
  await withServer({ source, resolveTenant: authenticated }, async (base) => {
    const res = await fetch(`${base}/machine?tenant=tenant-b&machine=m1&from=0&to=60000`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { rows: [{ metric: "metric.00", value: 7 }] });
  });
  assert.equal(calls[0]?.values[0], "tenant-a");
  assert.match(calls[0]?.text ?? "", /DISTINCT ON/);
});

test("the machine drill-down requires an authenticated tenant", async () => {
  const { source, calls } = fakeSource();
  await withServer({ source, resolveTenant: anonymous }, async (base) => {
    assert.equal((await fetch(`${base}/machine?machine=m1&from=0&to=60000`)).status, 401);
  });
  assert.equal(calls.length, 0);
});

test("the machine drill-down rejects a window longer than six hours", async () => {
  const { source, calls } = fakeSource();
  await withServer({ source, resolveTenant: authenticated }, async (base) => {
    assert.equal((await fetch(`${base}/machine?machine=m1&from=0&to=${MAX_HISTORY_MS + 1}`)).status, 400);
  });
  assert.equal(calls.length, 0);
});
