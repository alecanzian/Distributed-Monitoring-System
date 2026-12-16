import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Identity } from "./auth.js";
import { createQueryServer, type RowSource } from "./server.js";

const ALERT_ID = "5d3c8a2e-9b1f-4c7d-8e6a-0f1b2c3d4e5f";
const operator: Identity = { tenantId: "tenant-a", subject: "ops-1", roles: ["operator"] };
const manager: Identity = { tenantId: "tenant-a", subject: "mgr-1", roles: ["manager"] };

function fakeSource(result: Record<string, unknown>[] | Error) {
  const calls: { text: string; values: unknown[] }[] = [];
  const source: RowSource = {
    async rows(text, values) {
      calls.push({ text, values });
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { source, calls };
}

async function withServer(
  options: { source: RowSource; identity: Identity | null; withIdentity?: boolean },
  run: (base: string) => Promise<void>,
): Promise<void> {
  const server = createQueryServer({
    source: options.source,
    resolveTenant: async () => options.identity?.tenantId ?? null,
    ...(options.withIdentity === false ? {} : { resolveIdentity: async () => options.identity }),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await run(base);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const path = `/alerts/acknowledge?alert=${ALERT_ID}`;

test("without a verified caller the acknowledgement is refused with 401 and nothing is written", async () => {
  const { source, calls } = fakeSource([]);
  await withServer({ source, identity: null }, async (base) => {
    assert.equal((await fetch(`${base}${path}`, { method: "POST" })).status, 401);
  });
  assert.equal(calls.length, 0);
});

test("a manager is refused with 403 and nothing is written (R6)", async () => {
  const { source, calls } = fakeSource([]);
  await withServer({ source, identity: manager }, async (base) => {
    assert.equal((await fetch(`${base}${path}`, { method: "POST" })).status, 403);
  });
  assert.equal(calls.length, 0);
});

test("an operator acknowledges with the tenant and subject from the identity, ignoring any tenant in the URL", async () => {
  const row = { alert_id: ALERT_ID, acknowledged_at: "2026-12-16T18:00:00Z", acknowledged_by: "ops-1" };
  const { source, calls } = fakeSource([row]);
  await withServer({ source, identity: operator }, async (base) => {
    const res = await fetch(`${base}${path}&tenant=tenant-b`, { method: "POST" });
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as { alert: { acknowledged_by: string } }).alert.acknowledged_by, "ops-1");
  });
  assert.deepEqual(calls[0]?.values, ["tenant-a", ALERT_ID, "ops-1"]);
});

test("an alert of another tenant, or one already acknowledged, gives 404", async () => {
  const { source } = fakeSource([]);
  await withServer({ source, identity: operator }, async (base) => {
    assert.equal((await fetch(`${base}${path}`, { method: "POST" })).status, 404);
  });
});

test("a malformed alert id is refused with 400 before the database is asked", async () => {
  const { source, calls } = fakeSource([]);
  await withServer({ source, identity: operator }, async (base) => {
    assert.equal((await fetch(`${base}/alerts/acknowledge?alert=not-a-uuid`, { method: "POST" })).status, 400);
  });
  assert.equal(calls.length, 0);
});

test("reading the acknowledge route with GET is refused with 405", async () => {
  const { source, calls } = fakeSource([]);
  await withServer({ source, identity: operator }, async (base) => {
    assert.equal((await fetch(`${base}${path}`)).status, 405);
  });
  assert.equal(calls.length, 0);
});

test("without an identity resolver the acknowledge route is not served", async () => {
  const { source, calls } = fakeSource([]);
  await withServer({ source, identity: operator, withIdentity: false }, async (base) => {
    assert.equal((await fetch(`${base}${path}`, { method: "POST" })).status, 404);
  });
  assert.equal(calls.length, 0);
});

test("a database failure gives 500 without exposing internal details", async () => {
  const { source } = fakeSource(new Error("connection refused at 10.0.0.5:5432"));
  await withServer({ source, identity: operator }, async (base) => {
    const res = await fetch(`${base}${path}`, { method: "POST" });
    const body = await res.text();
    assert.equal(res.status, 500);
    assert.ok(!body.includes("10.0.0.5"));
  });
});
