import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRule, ruleFailure } from "./rule-form.js";

const METRICS = ["metric.00", "metric.01"];

test("accepts a listed metric and a numeric threshold, trimmed of spaces", () => {
  assert.deepEqual(checkRule({ metric: "metric.00", comparator: ">", threshold: " 42.5 " }, METRICS), {
    ok: true,
    rule: { metric: "metric.00", comparator: ">", threshold: 42.5 },
  });
});

test("refuses a metric that is not in the list, including none chosen", () => {
  assert.deepEqual(checkRule({ metric: "", comparator: ">", threshold: "1" }, METRICS), {
    ok: false,
    message: "Choose a metric from the list.",
  });
  assert.deepEqual(checkRule({ metric: "made.up", comparator: "<", threshold: "1" }, METRICS), {
    ok: false,
    message: "Choose a metric from the list.",
  });
});

test("refuses a threshold that is empty, not a number, or infinite", () => {
  for (const threshold of ["", "   ", "abc", "Infinity"]) {
    assert.deepEqual(checkRule({ metric: "metric.00", comparator: ">", threshold }, METRICS), {
      ok: false,
      message: "Enter a number for the threshold.",
    });
  }
});

test("a refusal from the server says only operators can create rules", () => {
  assert.equal(ruleFailure({ reason: "forbidden", status: 403 }), "Only operators can create alert rules.");
});

test("a bad request from the server says the rule was not accepted", () => {
  assert.match(ruleFailure({ reason: "bad-request", status: 400 }), /not accepted/);
});
