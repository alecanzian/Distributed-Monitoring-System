import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStoreAlertsQuery, MAX_ALERTS_PER_INSERT } from "./alert-store.js";
import type { FiredAlert } from "./alert-firing.js";

const alert = (overrides: Partial<FiredAlert> = {}): FiredAlert => ({
  ruleId: "5d3c8a2e-9b1f-4c7d-8e6a-0f1b2c3d4e5f",
  machineId: "m1",
  metric: "cpu.load",
  windowStart: "2026-12-16T18:00:00.000Z",
  value: 0.95,
  ...overrides,
});

test("a replayed window is skipped, because the unique key makes the second insert a no-op", () => {
  const query = buildStoreAlertsQuery({ tenantId: "tenant-a", alerts: [alert()] });
  assert.match(query.text, /ON CONFLICT \(rule_id, machine_id, window_start\) DO NOTHING$/);
});

test("the tenant comes first, and each alert's values follow in order", () => {
  const query = buildStoreAlertsQuery({ tenantId: "tenant-a", alerts: [alert(), alert({ machineId: "m2" })] });
  assert.equal(query.values[0], "tenant-a");
  assert.equal(query.values[2], "m1");
  assert.equal(query.values[9], "m2");
  assert.equal(query.values.length, 14);
});

test("every value is a bound parameter, never written into the SQL", () => {
  const hostile = buildStoreAlertsQuery({
    tenantId: "x' OR '1'='1",
    alerts: [alert({ machineId: "m'; DROP TABLE alerts; --" })],
  });
  assert.equal(hostile.text.includes("DROP"), false);
  assert.equal(hostile.values[2], "m'; DROP TABLE alerts; --");
});

test("an empty set, a missing tenant and an oversized set are all refused", () => {
  assert.throws(() => buildStoreAlertsQuery({ tenantId: "tenant-a", alerts: [] }), RangeError);
  assert.throws(() => buildStoreAlertsQuery({ tenantId: "", alerts: [alert()] }), RangeError);
  const many = Array.from({ length: MAX_ALERTS_PER_INSERT + 1 }, () => alert());
  assert.throws(() => buildStoreAlertsQuery({ tenantId: "tenant-a", alerts: many }), RangeError);
});
