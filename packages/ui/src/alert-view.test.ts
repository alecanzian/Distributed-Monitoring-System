import { test } from "node:test";
import assert from "node:assert/strict";
import { alertState } from "./alert-view.js";

test("an alert with no acknowledgement is open", () => {
  assert.equal(alertState({ acknowledged_at: null }), "open");
});

test("an alert with an acknowledgement time is acknowledged", () => {
  assert.equal(alertState({ acknowledged_at: "2026-12-16T18:05:00Z" }), "acknowledged");
});
