import { test } from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "./client.js";

interface Call {
  url: string;
  authorization: string | undefined;
}

function fakeFetch(status: number, body: unknown = { rows: [] }) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(input), authorization: headers.get("authorization") ?? undefined });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { impl, calls };
}

const params = { machine: "m1", from: 0, to: 60_000 };

test("sends the bearer token with every request", async () => {
  const { impl, calls } = fakeFetch(200);
  const client = createApiClient({ baseUrl: "/api", getToken: () => "tok-1", fetchImpl: impl });
  await client.history(params);
  await client.machine(params);
  assert.deepEqual(
    calls.map((c) => c.authorization),
    ["Bearer tok-1", "Bearer tok-1"],
  );
});

test("does not call the API at all when nobody is signed in", async () => {
  const { impl, calls } = fakeFetch(200);
  const client = createApiClient({ baseUrl: "/api", getToken: () => null, fetchImpl: impl });
  assert.deepEqual(await client.history(params), { ok: false, reason: "unauthenticated" });
  assert.equal(calls.length, 0);
});

test("reports 401 and 403 as different reasons", async () => {
  const unauth = createApiClient({ baseUrl: "/api", getToken: () => "t", fetchImpl: fakeFetch(401).impl });
  const forbidden = createApiClient({ baseUrl: "/api", getToken: () => "t", fetchImpl: fakeFetch(403).impl });
  assert.deepEqual(await unauth.history(params), { ok: false, reason: "unauthenticated", status: 401 });
  assert.deepEqual(await forbidden.history(params), { ok: false, reason: "forbidden", status: 403 });
});

test("returns the rows on success", async () => {
  const rows = [{ metric: "metric.00", event_time: "2026-01-01T00:00:00Z", value: 1, quality: "good" }];
  const client = createApiClient({ baseUrl: "/api", getToken: () => "t", fetchImpl: fakeFetch(200, { rows }).impl });
  assert.deepEqual(await client.history(params), { ok: true, data: rows });
});

test("builds the history URL with the machine, window and optional metric", async () => {
  const { impl, calls } = fakeFetch(200);
  const client = createApiClient({ baseUrl: "/api", getToken: () => "t", fetchImpl: impl });
  await client.history({ ...params, metric: "metric.07" });
  const url = new URL(calls[0]?.url ?? "", "http://x");
  assert.equal(url.pathname, "/api/history");
  assert.equal(url.searchParams.get("machine"), "m1");
  assert.equal(url.searchParams.get("metric"), "metric.07");
});

test("reports a network failure without throwing", async () => {
  const failing = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  const client = createApiClient({ baseUrl: "/api", getToken: () => "t", fetchImpl: failing });
  assert.deepEqual(await client.history(params), { ok: false, reason: "network" });
});

test("reports a bad request and a server error", async () => {
  const bad = createApiClient({ baseUrl: "/api", getToken: () => "t", fetchImpl: fakeFetch(400).impl });
  const broken = createApiClient({ baseUrl: "/api", getToken: () => "t", fetchImpl: fakeFetch(500).impl });
  assert.deepEqual(await bad.history(params), { ok: false, reason: "bad-request", status: 400 });
  assert.deepEqual(await broken.history(params), { ok: false, reason: "server-error", status: 500 });
});
