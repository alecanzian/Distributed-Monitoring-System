import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Identity } from "./auth.js";
import { createQueryServer, type RowSource } from "./server.js";

const operator: Identity = { tenantId: "tenant-a", subject: "ops-1", roles: ["operator"] };
const manager: Identity = { tenantId: "tenant-a", subject: "mgr-1", roles: ["manager"] };
const validRule = { metric: "cpu.load", comparator: ">", threshold: 0.9 };
const stored = { rule_id: "5d3c8a2e-9b1f-4c7d-8e6a-0f1b2c3d4e5f", metric: "cpu.load", comparator: ">", threshold: 0.9 };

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

const post = (base: string, body: string) =>
  fetch(`${base}/alerts/rules`, { method: "POST", headers: { "content-type": "application/json" }, body });

test("without a verified caller a rule is refused with 401 and nothing is stored", async () => {
  const { source, calls } = fakeSource([stored]);
  await withServer({ source, identity: null }, async (base) => {
    assert.equal((await post(base, JSON.stringify(validRule))).status, 401);
  });
  assert.equal(calls.length, 0);
});

test("a manager is refused with 403 and nothing is stored (R6)", async () => {
  const { source, calls } = fakeSource([stored]);
  await withServer({ source, identity: manager }, async (base) => {
    assert.equal((await post(base, JSON.stringify(validRule))).status, 403);
  });
  assert.equal(calls.length, 0);
});

test("an operator stores a rule for their own tenant, ignoring any tenant in the body", async () => {
  const { source, calls } = fakeSource([stored]);
  await withServer({ source, identity: operator }, async (base) => {
    const res = await post(base, JSON.stringify({ ...validRule, tenant_id: "tenant-b" }));
    assert.equal(res.status, 201);
    assert.equal(((await res.json()) as { rule: { metric: string } }).rule.metric, "cpu.load");
  });
  assert.deepEqual(calls[0]?.values, ["tenant-a", "cpu.load", ">", 0.9]);
});

test("an invalid rule is refused with 400 before anything is stored", async () => {
  const { source, calls } = fakeSource([stored]);
  await withServer({ source, identity: operator }, async (base) => {
    assert.equal((await post(base, JSON.stringify({ ...validRule, comparator: "=" }))).status, 400);
  });
  assert.equal(calls.length, 0);
});

test("a body that is not JSON is refused with 400", async () => {
  const { source, calls } = fakeSource([stored]);
  await withServer({ source, identity: operator }, async (base) => {
    assert.equal((await post(base, "{not json")).status, 400);
  });
  assert.equal(calls.length, 0);
});

test("a body larger than the limit is refused with 413", async () => {
  const { source, calls } = fakeSource([stored]);
  const huge = JSON.stringify({ ...validRule, metric: "x".repeat(5000) });
  await withServer({ source, identity: operator }, async (base) => {
    assert.equal((await post(base, huge)).status, 413);
  });
  assert.equal(calls.length, 0);
});

test("reading the rules route with GET is refused with 405", async () => {
  const { source, calls } = fakeSource([stored]);
  await withServer({ source, identity: operator }, async (base) => {
    assert.equal((await fetch(`${base}/alerts/rules`)).status, 405);
  });
  assert.equal(calls.length, 0);
});

test("without an identity resolver the rules route is not served", async () => {
  const { source, calls } = fakeSource([stored]);
  await withServer({ source, identity: operator, withIdentity: false }, async (base) => {
    assert.equal((await post(base, JSON.stringify(validRule))).status, 404);
  });
  assert.equal(calls.length, 0);
});

test("a database failure gives 500 without exposing internal details", async () => {
  const { source } = fakeSource(new Error("connection refused at 10.0.0.5:5432"));
  await withServer({ source, identity: operator }, async (base) => {
    const res = await post(base, JSON.stringify(validRule));
    const body = await res.text();
    assert.equal(res.status, 500);
    assert.ok(!body.includes("10.0.0.5"));
  });
});
