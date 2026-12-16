import { test } from "node:test";
import assert from "node:assert/strict";
import { buildListAlertsQuery, DEFAULT_ALERT_LIMIT, MAX_ALERT_LIMIT } from "./alert-list.js";

test("the listing starts with the tenant condition", () => {
  assert.match(buildListAlertsQuery({ tenantId: "tenant-a" }).text, /WHERE tenant_id = \$1/);
});

test("the newest alerts come first, and the limit is the default when none is given", () => {
  const query = buildListAlertsQuery({ tenantId: "tenant-a" });
  assert.match(query.text, /ORDER BY fired_at DESC/);
  assert.deepEqual(query.values, ["tenant-a", DEFAULT_ALERT_LIMIT]);
});

test("the tenant and limit are bound as parameters, never written into the SQL", () => {
  const hostile = buildListAlertsQuery({ tenantId: "x' OR '1'='1", limit: 5 });
  assert.equal(hostile.text.includes("OR '1'"), false);
  assert.equal(hostile.values[0], "x' OR '1'='1");
});

test("a limit outside the allowed range is refused", () => {
  assert.throws(() => buildListAlertsQuery({ tenantId: "tenant-a", limit: 0 }), RangeError);
  assert.throws(() => buildListAlertsQuery({ tenantId: "tenant-a", limit: MAX_ALERT_LIMIT + 1 }), RangeError);
  assert.throws(() => buildListAlertsQuery({ tenantId: "tenant-a", limit: 2.5 }), RangeError);
});

test("a missing tenant is refused", () => {
  assert.throws(() => buildListAlertsQuery({ tenantId: "" }), RangeError);
});
