import { test } from "node:test";
import assert from "node:assert/strict";
import { SimConfig } from "./config.js";

test("uses the documented defaults when nothing is set", () => {
  const config = SimConfig.parse({});
  assert.equal(config.SIM_MACHINES, 10);
  assert.equal(config.SIM_METRICS, 50);
  assert.equal(config.SIM_INTERVAL_MS, 10_000);
});

test("rejects more machines than a tenant may have (U2)", () => {
  assert.equal(SimConfig.safeParse({ SIM_MACHINES: "201" }).success, false);
});

test("rejects a non-numeric machine count", () => {
  assert.equal(SimConfig.safeParse({ SIM_MACHINES: "many" }).success, false);
});
