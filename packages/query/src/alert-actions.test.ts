import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAcknowledgeQuery } from "./alert-actions.js";

const base = {
  tenantId: "tenant-a",
  alertId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
  actor: "operator-1",
};

test("the acknowledgement starts with the tenant condition", () => {
  assert.match(buildAcknowledgeQuery(base).text, /WHERE tenant_id = \$1/);
});

test("an alert that is already acknowledged is left as it was", () => {
  assert.match(buildAcknowledgeQuery(base).text, /acknowledged_at IS NULL/);
});

test("the tenant, alert and actor are bound as parameters, never written into the SQL", () => {
  const hostile = buildAcknowledgeQuery({ ...base, tenantId: "x' OR '1'='1" });
  assert.ok(!hostile.text.includes("OR '1'"));
  assert.deepEqual(hostile.values, ["x' OR '1'='1", base.alertId, base.actor]);
});

test("records the actor and binds the values in order", () => {
  const query = buildAcknowledgeQuery(base);
  assert.deepEqual(query.values, ["tenant-a", base.alertId, "operator-1"]);
  assert.match(query.text, /acknowledged_by = \$3/);
});

test("refuses a missing tenant", () => {
  assert.throws(() => buildAcknowledgeQuery({ ...base, tenantId: "" }), RangeError);
});

test("refuses an alert id that is not a UUID", () => {
  assert.throws(() => buildAcknowledgeQuery({ ...base, alertId: "1; DROP TABLE alerts" }), RangeError);
  assert.throws(() => buildAcknowledgeQuery({ ...base, alertId: "" }), RangeError);
});

test("refuses an empty or overlong actor", () => {
  assert.throws(() => buildAcknowledgeQuery({ ...base, actor: "" }), RangeError);
  assert.throws(() => buildAcknowledgeQuery({ ...base, actor: "x".repeat(201) }), RangeError);
});
