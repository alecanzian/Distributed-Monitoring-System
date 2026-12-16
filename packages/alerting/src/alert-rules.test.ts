import { test } from "node:test";
import assert from "node:assert/strict";
import { isTriggered, parseRule } from "./alert-rules.js";

test("accepts a well-formed rule", () => {
  assert.deepEqual(parseRule({ metric: "cpu", comparator: ">", threshold: 90 }), {
    metric: "cpu",
    comparator: ">",
    threshold: 90,
  });
});

test("refuses a rule with a missing or empty metric", () => {
  assert.throws(() => parseRule({ comparator: ">", threshold: 1 }), RangeError);
  assert.throws(() => parseRule({ metric: "", comparator: ">", threshold: 1 }), RangeError);
  assert.throws(() => parseRule({ metric: "x".repeat(201), comparator: ">", threshold: 1 }), RangeError);
});

test("refuses a comparator other than greater-than or less-than", () => {
  assert.throws(() => parseRule({ metric: "cpu", comparator: ">=", threshold: 1 }), RangeError);
  assert.throws(() => parseRule({ metric: "cpu", comparator: "==", threshold: 1 }), RangeError);
});

test("refuses a threshold that is not a finite number", () => {
  assert.throws(() => parseRule({ metric: "cpu", comparator: ">", threshold: "90" }), RangeError);
  assert.throws(() => parseRule({ metric: "cpu", comparator: ">", threshold: Number.NaN }), RangeError);
  assert.throws(() => parseRule({ metric: "cpu", comparator: ">", threshold: Infinity }), RangeError);
});

test("refuses input that is not an object", () => {
  assert.throws(() => parseRule(null), RangeError);
  assert.throws(() => parseRule("cpu > 90"), RangeError);
});

test("a greater-than rule triggers only above the threshold", () => {
  const rule = { metric: "cpu", comparator: ">" as const, threshold: 90 };
  assert.equal(isTriggered(rule, 95), true);
  assert.equal(isTriggered(rule, 90), false, "exactly at the threshold does not trigger");
  assert.equal(isTriggered(rule, 85), false);
});

test("a less-than rule triggers only below the threshold", () => {
  const rule = { metric: "pressure", comparator: "<" as const, threshold: 10 };
  assert.equal(isTriggered(rule, 5), true);
  assert.equal(isTriggered(rule, 10), false, "exactly at the threshold does not trigger");
  assert.equal(isTriggered(rule, 15), false);
});

test("a window with no good samples never triggers", () => {
  const rule = { metric: "cpu", comparator: ">" as const, threshold: 0 };
  assert.equal(isTriggered(rule, null), false);
  assert.equal(isTriggered(rule, Number.NaN), false);
});
