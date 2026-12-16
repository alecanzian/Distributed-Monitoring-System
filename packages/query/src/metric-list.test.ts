import { test } from "node:test";
import assert from "node:assert/strict";
import { buildListMetricsQuery } from "./metric-list.js";

const SINCE = Date.UTC(2026, 11, 16, 12);

test("starts with the tenant condition and binds the values in order", () => {
  const query = buildListMetricsQuery({ tenantId: "tenant-a", sinceMs: SINCE });
  assert.match(query.text, /WHERE tenant_id = \$1/);
  assert.deepEqual(query.values, ["tenant-a", "2026-12-16T12:00:00.000Z", 500]);
});

test("the tenant and the window are bound as parameters, never written into the SQL", () => {
  const query = buildListMetricsQuery({ tenantId: "tenant-a", sinceMs: SINCE });
  assert.ok(!query.text.includes("tenant-a"));
  assert.ok(!query.text.includes("2026-12-16"));
});

test("the limit defaults to 500 and is bounded at 1000", () => {
  assert.equal(buildListMetricsQuery({ tenantId: "t", sinceMs: SINCE, limit: 1000 }).values[2], 1000);
  assert.throws(() => buildListMetricsQuery({ tenantId: "t", sinceMs: SINCE, limit: 0 }), RangeError);
  assert.throws(() => buildListMetricsQuery({ tenantId: "t", sinceMs: SINCE, limit: 1001 }), RangeError);
});

test("a missing tenant or a time that is not finite is refused", () => {
  assert.throws(() => buildListMetricsQuery({ tenantId: "", sinceMs: SINCE }), RangeError);
  assert.throws(() => buildListMetricsQuery({ tenantId: "t", sinceMs: Number.NaN }), RangeError);
});
