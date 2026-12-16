import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Identity } from "./auth.js";
import { createQueryServer, type RowSource } from "./server.js";

const MANAGER: Identity = { tenantId: "tenant-a", subject: "mgr-1", roles: ["manager"] };
const OPERATOR: Identity = { tenantId: "tenant-a", subject: "ops-1", roles: ["operator"] };
const NOBODY: Identity = { tenantId: "tenant-a", subject: "none-1", roles: [] };

function identityFor(header: string | undefined): Identity | null {
  if (header === "Bearer manager") return MANAGER;
  if (header === "Bearer operator") return OPERATOR;
  if (header === "Bearer nobody") return NOBODY;
  return null;
}

async function withServer(run: (base: string, calls: { text: string; values: unknown[] }[]) => Promise<void>): Promise<void> {
  const calls: { text: string; values: unknown[] }[] = [];
  const source: RowSource = {
    async rows(text, values) {
      calls.push({ text, values });
      return [{ alert_id: "5d3c8a2e-9b1f-4c7d-8e6a-0f1b2c3d4e5f", metric: "cpu.load", acknowledged_at: null }];
    },
  };
  const server = createQueryServer({
    source,
    resolveTenant: async (req) => identityFor(req.headers.authorization)?.tenantId ?? null,
    resolveIdentity: async (req) => identityFor(req.headers.authorization),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await run(base, calls);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("a manager reads the tenant's alerts, and the query is scoped to their tenant", async () => {
  await withServer(async (base, calls) => {
    const res = await fetch(`${base}/alerts`, { headers: { authorization: "Bearer manager" } });
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as { alerts: unknown[] }).alerts.length, 1);
    assert.deepEqual(calls[0]?.values, ["tenant-a", 50]);
  });
});

test("an operator can read alerts too (R6)", async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(`${base}/alerts`, { headers: { authorization: "Bearer operator" } })).status, 200);
  });
});

test("a caller with no roles is refused with 403 and nothing is read", async () => {
  await withServer(async (base, calls) => {
    assert.equal((await fetch(`${base}/alerts`, { headers: { authorization: "Bearer nobody" } })).status, 403);
    assert.equal(calls.length, 0);
  });
});

test("the limit is passed to the query, and a limit out of range is refused before any read", async () => {
  await withServer(async (base, calls) => {
    const headers = { authorization: "Bearer manager" };
    assert.equal((await fetch(`${base}/alerts?limit=5`, { headers })).status, 200);
    assert.deepEqual(calls[0]?.values, ["tenant-a", 5]);
    assert.equal((await fetch(`${base}/alerts?limit=500`, { headers })).status, 400);
    assert.equal((await fetch(`${base}/alerts?limit=abc`, { headers })).status, 400);
    assert.equal(calls.length, 1);
  });
});

test("the alert list is read only: other methods are refused with 405", async () => {
  await withServer(async (base, calls) => {
    const res = await fetch(`${base}/alerts`, { method: "POST", headers: { authorization: "Bearer manager" } });
    assert.equal(res.status, 405);
    assert.equal(calls.length, 0);
  });
});
