import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_HISTORY_MS } from "./history.js";
import { buildSnapshotQuery } from "./snapshot.js";

const base = { tenantId: "tenant-a", machineId: "m1", fromMs: 0, toMs: 60_000 };

test("every snapshot query starts with the tenant condition", () => {
  const { text } = buildSnapshotQuery(base);
  assert.match(text, /WHERE tenant_id = \$1 AND machine_id = \$2/);
});

test("the tenant and machine are bound as parameters, never written into the SQL", () => {
  const hostile = { ...base, tenantId: "tenant-a' OR '1'='1", machineId: "m1'; DROP TABLE samples; --" };
  const { text, values } = buildSnapshotQuery(hostile);
  assert.equal(text.includes("OR '1'"), false);
  assert.equal(text.includes("DROP"), false);
  assert.equal(values[0], hostile.tenantId);
  assert.equal(values[1], hostile.machineId);
});

test("keeps the latest sample per metric and binds the window in order", () => {
  const { text, values } = buildSnapshotQuery(base);
  assert.match(text, /DISTINCT ON \(metric\)/);
  assert.match(text, /ORDER BY metric, window_start DESC/);
  assert.match(text, /FROM summaries/);
  assert.doesNotMatch(text, /FROM samples/);
  assert.deepEqual(values.slice(2), [new Date(0).toISOString(), new Date(60_000).toISOString()]);
});

test("rejects a window longer than six hours", () => {
  assert.throws(() => buildSnapshotQuery({ ...base, toMs: MAX_HISTORY_MS + 1 }), RangeError);
});

test("rejects a missing tenant and an inverted window", () => {
  assert.throws(() => buildSnapshotQuery({ ...base, tenantId: "" }), RangeError);
  assert.throws(() => buildSnapshotQuery({ ...base, fromMs: 10, toMs: 10 }), RangeError);
});
