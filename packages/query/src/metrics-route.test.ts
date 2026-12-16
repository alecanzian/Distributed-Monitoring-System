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
      return [{ metric: "metric.00" }, { metric: "metric.01" }];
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

test("a manager gets the metric names, read for the caller's tenant only", async () => {
  await withServer(async (base, calls) => {
    const res = await fetch(`${base}/metrics`, { headers: { authorization: "Bearer manager" } });
    assert.equal(res.status, 200);
    assert.deepEqual(((await res.json()) as { metrics: string[] }).metrics, ["metric.00", "metric.01"]);
    assert.equal(calls[0]?.values[0], "tenant-a");
  });
});

test("an operator can read the metric names too (R6)", async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(`${base}/metrics`, { headers: { authorization: "Bearer operator" } })).status, 200);
  });
});

test("a caller with no roles is refused with 403 and nothing is read", async () => {
  await withServer(async (base, calls) => {
    assert.equal((await fetch(`${base}/metrics`, { headers: { authorization: "Bearer nobody" } })).status, 403);
    assert.equal(calls.length, 0);
  });
});

test("without a token the metrics are refused with 401", async () => {
  await withServer(async (base, calls) => {
    assert.equal((await fetch(`${base}/metrics`)).status, 401);
    assert.equal(calls.length, 0);
  });
});
