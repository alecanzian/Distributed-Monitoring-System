import { test } from "node:test";
import assert from "node:assert/strict";
import { createQueryServer, type RefusalEntry, type RowSource } from "./server.js";

test("a refused request is logged with its status and path, never the token", async () => {
  const entries: RefusalEntry[] = [];
  const source: RowSource = { rows: async () => [] };
  const server = createQueryServer({
    source,
    resolveTenant: async () => null,
    onRefusal: (entry) => entries.push(entry),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  try {
    const { port } = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${port}/history`, {
      headers: { authorization: "Bearer secret-token-value" },
    });
    assert.equal(res.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  assert.deepEqual(entries, [
    { level: "warn", msg: "request refused", status: 401, method: "GET", path: "/history", error: "unauthenticated" },
  ]);
  assert.ok(!JSON.stringify(entries).includes("secret-token-value"));
});

test("a request without a log hook is still refused, with nothing logged", async () => {
  const server = createQueryServer({ source: { rows: async () => [] }, resolveTenant: async () => null });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  try {
    const { port } = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${port}/history`);
    assert.equal(res.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
