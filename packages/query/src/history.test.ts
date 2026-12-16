import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_HISTORY_MS, buildHistoryQuery, type HistoryRequest } from "./history.js";

const base: HistoryRequest = {
  tenantId: "tenant-a",
  machineId: "site-1-m000",
  fromMs: 1_700_000_000_000,
  toMs: 1_700_000_000_000 + 60_000,
};

test("every query starts with the tenant condition", () => {
  const { text } = buildHistoryQuery(base);
  assert.match(text, /WHERE tenant_id = \$1 AND machine_id = \$2/);
});

test("the tenant and machine are bound as parameters, never written into the SQL", () => {
  const hostile = { ...base, tenantId: "x' OR '1'='1", machineId: "m'; DROP TABLE samples; --" };
  const { text, values } = buildHistoryQuery(hostile);
  assert.equal(text.includes("OR '1'"), false);
  assert.equal(text.includes("DROP"), false);
  assert.equal(values[0], "x' OR '1'='1");
  assert.equal(values[1], "m'; DROP TABLE samples; --");
});

test("binds the window as ISO timestamps in order", () => {
  const { values } = buildHistoryQuery(base);
  assert.deepEqual(values, [
    "tenant-a",
    "site-1-m000",
    new Date(base.fromMs).toISOString(),
    new Date(base.toMs).toISOString(),
  ]);
});

test("adds a metric condition only when a metric is requested", () => {
  const without = buildHistoryQuery(base);
  assert.equal(without.text.includes("metric = $"), false);

  const withMetric = buildHistoryQuery({ ...base, metric: "metric.00" });
  assert.match(withMetric.text, /AND metric = \$5/);
  assert.equal(withMetric.values[4], "metric.00");
});

test("accepts the full six-hour window", () => {
  assert.doesNotThrow(() => buildHistoryQuery({ ...base, toMs: base.fromMs + MAX_HISTORY_MS }));
});

test("rejects a window longer than six hours", () => {
  assert.throws(() => buildHistoryQuery({ ...base, toMs: base.fromMs + MAX_HISTORY_MS + 1 }), RangeError);
});

test("rejects an empty or inverted window", () => {
  assert.throws(() => buildHistoryQuery({ ...base, toMs: base.fromMs }), RangeError);
  assert.throws(() => buildHistoryQuery({ ...base, toMs: base.fromMs - 1 }), RangeError);
});

test("rejects a missing tenant or machine", () => {
  assert.throws(() => buildHistoryQuery({ ...base, tenantId: "" }), RangeError);
  assert.throws(() => buildHistoryQuery({ ...base, machineId: "" }), RangeError);
});

test("rejects non-integer timestamps", () => {
  assert.throws(() => buildHistoryQuery({ ...base, fromMs: 1.5 }), RangeError);
});

test("reads the one-minute summaries, not raw samples, and skips windows with no good data", () => {
  const { text } = buildHistoryQuery(base);
  assert.match(text, /FROM summaries/);
  assert.match(text, /window_ms = 60000/);
  assert.match(text, /mean IS NOT NULL/);
  assert.doesNotMatch(text, /FROM samples/);
});
