import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import type { Identity } from "./auth.js";
import { createQueryServer, type RowSource } from "./server.js";

const OPERATOR: Identity = { tenantId: "tenant-a", subject: "ops-1", roles: ["operator"] };
const MANAGER: Identity = { tenantId: "tenant-a", subject: "mgr-1", roles: ["manager"] };
const ALERT = "5d3c8a2e-9b1f-4c7d-8e6a-0f1b2c3d4e5f";
const RULE = JSON.stringify({ metric: "cpu.load", comparator: ">", threshold: 0.9 });

interface RouteCase {
  name: string;
  method: "GET" | "POST";
  path: string;
  body?: string;
  /** Write routes change data, so they also need the operator role (R6). */
  write: boolean;
  /** A stream never ends, so it is only checked for the refusal without a token. */
  streams?: boolean;
  /** The status an operator gets back. */
  ok?: number;
}

/** Every route the server serves, with the call that exercises it. */
const ROUTES: RouteCase[] = [
  { name: "history", method: "GET", path: "/history?machine=m1&from=0&to=60000", write: false, ok: 200 },
  { name: "machine drill-down", method: "GET", path: "/machine?machine=m1&from=0&to=60000", write: false, ok: 200 },
  { name: "list alerts", method: "GET", path: "/alerts", write: false, ok: 200 },
  { name: "list metrics", method: "GET", path: "/metrics", write: false, ok: 200 },
  { name: "live stream", method: "GET", path: "/stream?machine=m1", write: false, streams: true },
  { name: "acknowledge alert", method: "POST", path: `/alerts/acknowledge?alert=${ALERT}`, write: true, ok: 200 },
  { name: "create rule", method: "POST", path: "/alerts/rules", body: RULE, write: true, ok: 201 },
];

/** Routes that answer without a caller on purpose. */
const PUBLIC_PATHS = new Set(["/healthz"]);

function identityFor(header: string | undefined): Identity | null {
  if (header === "Bearer operator") return OPERATOR;
  if (header === "Bearer manager") return MANAGER;
  return null;
}

async function withServer(run: (base: string, calls: string[]) => Promise<void>): Promise<void> {
  const calls: string[] = [];
  const source: RowSource = {
    async rows(text) {
      calls.push(text);
      return [{ alert_id: ALERT, rule_id: ALERT, metric: "cpu.load", comparator: ">", threshold: 0.9, acknowledged_by: "ops-1" }];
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

function call(base: string, route: RouteCase, authorization?: string): Promise<Response> {
  const headers: Record<string, string> = {};
  if (authorization !== undefined) headers.authorization = authorization;
  if (route.body !== undefined) headers["content-type"] = "application/json";
  return fetch(`${base}${route.path}`, { method: route.method, headers, body: route.body });
}

for (const route of ROUTES) {
  test(`${route.name}: without a token the caller is refused with 401 and nothing is read or written`, async () => {
    await withServer(async (base, calls) => {
      assert.equal((await call(base, route)).status, 401);
      assert.equal(calls.length, 0);
    });
  });
}

for (const route of ROUTES.filter((r) => r.write && r.streams !== true)) {
  test(`${route.name}: a manager is refused with 403 and nothing is written (R6)`, async () => {
    await withServer(async (base, calls) => {
      assert.equal((await call(base, route, "Bearer manager")).status, 403);
      assert.equal(calls.length, 0);
    });
  });

  test(`${route.name}: an operator is let through`, async () => {
    await withServer(async (base, calls) => {
      const res = await call(base, route, "Bearer operator");
      assert.equal(res.status, route.ok);
      assert.equal(calls.length, 1);
    });
  });
}

test("every path the server serves is covered by this check, or is public", async () => {
  const source = await readFile(new URL("../src/server.ts", import.meta.url), "utf8");
  const served = new Set([...source.matchAll(/"(\/[a-z]+(?:\/[a-z]+)*)"/g)].map((match) => match[1]!));
  const covered = new Set([...ROUTES.map((route) => route.path.split("?")[0]!), ...PUBLIC_PATHS]);
  for (const path of served) {
    assert.ok(covered.has(path), `route ${path} has no authorization test`);
  }
});
