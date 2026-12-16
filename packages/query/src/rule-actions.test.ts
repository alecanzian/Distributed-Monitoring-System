import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCreateRuleQuery } from "./rule-actions.js";

const rule = { metric: "cpu.load", comparator: ">", threshold: 0.9 };
const base = { tenantId: "tenant-a", rule };

test("the rule is stored for the caller's tenant, with its values in order", () => {
  const query = buildCreateRuleQuery(base);
  assert.match(query.text, /^INSERT INTO alert_rules \(tenant_id, metric, comparator, threshold\)/);
  assert.deepEqual(query.values, ["tenant-a", "cpu.load", ">", 0.9]);
});

test("the values are bound as parameters, never written into the SQL", () => {
  const hostile = buildCreateRuleQuery({
    tenantId: "x' OR '1'='1",
    rule: { metric: "m'; DROP TABLE alerts; --", comparator: "<", threshold: 1 },
  });
  assert.equal(hostile.text.includes("DROP"), false);
  assert.equal(hostile.text.includes("OR '1'"), false);
  assert.equal(hostile.values[0], "x' OR '1'='1");
});

test("a missing tenant is refused", () => {
  assert.throws(() => buildCreateRuleQuery({ ...base, tenantId: "" }), RangeError);
});

test("a rule the evaluator would refuse is refused before anything is stored", () => {
  assert.throws(() => buildCreateRuleQuery({ tenantId: "tenant-a", rule: { ...rule, comparator: "=" } }), RangeError);
  assert.throws(() => buildCreateRuleQuery({ tenantId: "tenant-a", rule: { ...rule, threshold: Number.NaN } }), RangeError);
  assert.throws(() => buildCreateRuleQuery({ tenantId: "tenant-a", rule: { ...rule, metric: "" } }), RangeError);
  assert.throws(() => buildCreateRuleQuery({ tenantId: "tenant-a", rule: "not an object" }), RangeError);
});
