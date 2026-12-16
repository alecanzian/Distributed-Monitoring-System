import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLiveQuery } from "./live.js";

const base = { tenantId: "tenant-a", machineId: "site-1-m001", after: "2026-12-16T18:00:00.000Z" };

test("every live query starts with the tenant condition", () => {
  assert.match(buildLiveQuery(base).text, /WHERE tenant_id = \$1/);
});

test("the tenant is bound as a parameter, never written into the SQL", () => {
  const hostile = buildLiveQuery({ ...base, tenantId: "x' OR '1'='1" });
  assert.ok(!hostile.text.includes("OR '1'"));
  assert.equal(hostile.values[0], "x' OR '1'='1");
});

test("reads only one-minute summaries stored after the cursor, oldest first", () => {
  const query = buildLiveQuery(base);
  assert.match(query.text, /window_ms = 60000/);
  assert.match(query.text, /received_at > \$3::timestamptz/);
  assert.match(query.text, /ORDER BY received_at, metric/);
  assert.equal(query.values[2], base.after);
});

test("refuses a missing tenant or machine", () => {
  assert.throws(() => buildLiveQuery({ ...base, tenantId: "" }), RangeError);
  assert.throws(() => buildLiveQuery({ ...base, machineId: "" }), RangeError);
});

test("refuses a cursor that is not a timestamp", () => {
  assert.throws(() => buildLiveQuery({ ...base, after: "yesterday" }), RangeError);
  assert.throws(() => buildLiveQuery({ ...base, after: "c2" }), RangeError);
});

test("accepts the timestamp text PostgreSQL returns, with microseconds and a short offset", () => {
  const query = buildLiveQuery({ ...base, after: "2026-12-16 18:00:02.000002+00" });
  assert.equal(query.values[2], "2026-12-16 18:00:02.000002+00");
});
