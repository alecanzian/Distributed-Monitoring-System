import { test } from "node:test";
import assert from "node:assert/strict";
import { fireAlerts, type StoredRule, type WindowMean } from "./alert-firing.js";

const above: StoredRule = { ruleId: "r-1", metric: "cpu.load", comparator: ">", threshold: 0.9 };
const window = (overrides: Partial<WindowMean> = {}): WindowMean => ({
  machineId: "m1",
  metric: "cpu.load",
  windowStart: "2026-12-16T18:00:00.000Z",
  mean: 0.95,
  ...overrides,
});

test("a window whose mean triggers the rule fires, with its value and window", () => {
  assert.deepEqual(fireAlerts([above], [window()]), [
    { ruleId: "r-1", machineId: "m1", metric: "cpu.load", windowStart: "2026-12-16T18:00:00.000Z", value: 0.95 },
  ]);
});

test("a window that does not trigger the rule does not fire", () => {
  assert.deepEqual(fireAlerts([above], [window({ mean: 0.5 })]), []);
});

test("a mean exactly at the threshold does not fire a greater-than rule", () => {
  assert.deepEqual(fireAlerts([above], [window({ mean: 0.9 })]), []);
});

test("a window with no good data never fires", () => {
  assert.deepEqual(fireAlerts([above], [window({ mean: null })]), []);
});

test("a rule only sees windows of its own metric", () => {
  assert.deepEqual(fireAlerts([above], [window({ metric: "disk.io" })]), []);
});

test("two rules on one metric each fire for the same window", () => {
  const lower: StoredRule = { ruleId: "r-2", metric: "cpu.load", comparator: ">", threshold: 0.8 };
  const fired = fireAlerts([above, lower], [window()]);
  assert.deepEqual(fired.map((alert) => alert.ruleId), ["r-1", "r-2"]);
});

test("machines stay separate, each firing on its own window", () => {
  const fired = fireAlerts([above], [window({ machineId: "m1" }), window({ machineId: "m2", mean: 0.1 })]);
  assert.deepEqual(fired.map((alert) => alert.machineId), ["m1"]);
});

test("no rules or no windows fire nothing", () => {
  assert.deepEqual(fireAlerts([], [window()]), []);
  assert.deepEqual(fireAlerts([above], []), []);
});
