import { test } from "node:test";
import assert from "node:assert/strict";
import { createApiClient, type AlertRow, type RuleRow } from "./client.js";

interface Sent {
  url: string;
  method: string;
  authorization: string | undefined;
  contentType: string | null;
  body: string | null;
}

function recorder(status: number, body: unknown = {}) {
  const sent: Sent[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      authorization: headers.get("authorization") ?? undefined,
      contentType: headers.get("content-type"),
      body: typeof init?.body === "string" ? init.body : null,
    });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { impl, sent };
}

const alert: AlertRow = {
  alert_id: "11111111-1111-4111-8111-111111111111",
  rule_id: "22222222-2222-4222-8222-222222222222",
  machine_id: "site-1-m001",
  metric: "metric.00",
  window_start: "2026-12-16T18:00:00Z",
  value: 43.5,
  fired_at: "2026-12-16T18:01:00Z",
  acknowledged_at: null,
  acknowledged_by: null,
};

const rule: RuleRow = { rule_id: alert.rule_id, metric: "metric.00", comparator: ">", threshold: 50 };

test("lists alerts with the bearer token and the requested limit", async () => {
  const { impl, sent } = recorder(200, { alerts: [alert] });
  const client = createApiClient({ baseUrl: "/api", getToken: () => "tok", fetchImpl: impl });
  assert.deepEqual(await client.alerts({ limit: 20 }), { ok: true, data: [alert] });
  assert.equal(sent[0]?.url, "/api/alerts?limit=20");
  assert.equal(sent[0]?.method, "GET");
  assert.equal(sent[0]?.authorization, "Bearer tok");
});

test("acknowledges one alert with a POST to its id", async () => {
  const acknowledged = { alert_id: alert.alert_id, acknowledged_at: "2026-12-16T18:05:00Z", acknowledged_by: "op" };
  const { impl, sent } = recorder(200, { alert: acknowledged });
  const client = createApiClient({ baseUrl: "/api", getToken: () => "tok", fetchImpl: impl });
  assert.deepEqual(await client.acknowledge(alert.alert_id), { ok: true, data: acknowledged });
  assert.equal(sent[0]?.url, `/api/alerts/acknowledge?alert=${alert.alert_id}`);
  assert.equal(sent[0]?.method, "POST");
  assert.equal(sent[0]?.authorization, "Bearer tok");
});

test("creates a rule with the body sent as JSON", async () => {
  const { impl, sent } = recorder(201, { rule });
  const client = createApiClient({ baseUrl: "/api", getToken: () => "tok", fetchImpl: impl });
  assert.deepEqual(await client.createRule({ metric: "metric.00", comparator: ">", threshold: 50 }), {
    ok: true,
    data: rule,
  });
  assert.equal(sent[0]?.url, "/api/alerts/rules");
  assert.equal(sent[0]?.method, "POST");
  assert.equal(sent[0]?.contentType, "application/json");
  assert.deepEqual(JSON.parse(sent[0]?.body ?? "null"), { metric: "metric.00", comparator: ">", threshold: 50 });
});

test("a 404 on acknowledge keeps its status, so the screen can say the alert is gone", async () => {
  const { impl } = recorder(404, { error: "alert not found or already acknowledged" });
  const client = createApiClient({ baseUrl: "/api", getToken: () => "tok", fetchImpl: impl });
  assert.deepEqual(await client.acknowledge(alert.alert_id), { ok: false, reason: "server-error", status: 404 });
});

test("a 403 on create is reported as forbidden", async () => {
  const { impl } = recorder(403, { error: "forbidden" });
  const client = createApiClient({ baseUrl: "/api", getToken: () => "tok", fetchImpl: impl });
  assert.deepEqual(await client.createRule({ metric: "metric.00", comparator: ">", threshold: 50 }), {
    ok: false,
    reason: "forbidden",
    status: 403,
  });
});

test("without a token none of the alert calls are sent", async () => {
  const { impl, sent } = recorder(200);
  const client = createApiClient({ baseUrl: "/api", getToken: () => null, fetchImpl: impl });
  assert.deepEqual(await client.alerts(), { ok: false, reason: "unauthenticated" });
  assert.deepEqual(await client.acknowledge(alert.alert_id), { ok: false, reason: "unauthenticated" });
  assert.deepEqual(await client.createRule({ metric: "metric.00", comparator: ">", threshold: 50 }), {
    ok: false,
    reason: "unauthenticated",
  });
  assert.equal(sent.length, 0);
});

test("lists the metric names the tenant stores, with the bearer token", async () => {
  const { impl, sent } = recorder(200, { metrics: ["metric.00", "metric.01"] });
  const client = createApiClient({ baseUrl: "/api", getToken: () => "tok", fetchImpl: impl });
  assert.deepEqual(await client.metrics(), { ok: true, data: ["metric.00", "metric.01"] });
  assert.equal(sent[0]?.url, "/api/metrics");
  assert.equal(sent[0]?.authorization, "Bearer tok");
});

test("without a token the metric list is not requested", async () => {
  const { impl, sent } = recorder(200);
  const client = createApiClient({ baseUrl: "/api", getToken: () => null, fetchImpl: impl });
  assert.deepEqual(await client.metrics(), { ok: false, reason: "unauthenticated" });
  assert.equal(sent.length, 0);
});
