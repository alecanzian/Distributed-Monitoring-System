import { test } from "node:test";
import assert from "node:assert/strict";
import { acknowledgeFailure, alertState, markAcknowledged } from "./alert-view.js";

test("an alert with no acknowledgement is open", () => {
  assert.equal(alertState({ acknowledged_at: null }), "open");
});

test("an alert with an acknowledgement time is acknowledged", () => {
  assert.equal(alertState({ acknowledged_at: "2026-12-16T18:05:00Z" }), "acknowledged");
});

test("marking one alert acknowledged updates only that alert, and does not change the input", () => {
  const base = {
    rule_id: "r",
    machine_id: "m",
    metric: "metric.00",
    window_start: "2026-12-16T18:00:00Z",
    value: 1,
    fired_at: "2026-12-16T18:01:00Z",
    acknowledged_at: null,
    acknowledged_by: null,
  };
  const alerts = [
    { ...base, alert_id: "a" },
    { ...base, alert_id: "b" },
  ];
  const updated = markAcknowledged(alerts, { alert_id: "b", acknowledged_at: "2026-12-16T18:05:00Z", acknowledged_by: "op" });
  assert.equal(alertState(updated[0] ?? { acknowledged_at: "x" }), "open");
  assert.equal(alertState(updated[1] ?? { acknowledged_at: null }), "acknowledged");
  assert.equal(updated[1]?.acknowledged_by, "op");
  assert.equal(alerts[1]?.acknowledged_at, null);
});

test("a 404 says the alert is already acknowledged or gone, whatever the reason code", () => {
  assert.match(acknowledgeFailure({ reason: "server-error", status: 404 }), /already acknowledged/);
});

test("a refusal says only operators can acknowledge, and a dropped connection says so", () => {
  assert.equal(acknowledgeFailure({ reason: "forbidden", status: 403 }), "Only operators can acknowledge alerts.");
  assert.match(acknowledgeFailure({ reason: "network" }), /Check your connection/);
});
