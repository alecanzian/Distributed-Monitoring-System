import { test } from "node:test";
import assert from "node:assert/strict";
import { formatEvent, heartbeat } from "./sse.js";

test("frames an event with its name and one JSON data line", () => {
  assert.equal(formatEvent("summary", { metric: "cpu" }), 'event: summary\ndata: {"metric":"cpu"}\n\n');
});

test("a newline in the payload cannot split the frame", () => {
  const frame = formatEvent("summary", { note: "line one\nline two" });
  const dataLines = frame.split("\n").filter((line) => line.startsWith("data:"));
  assert.equal(dataLines.length, 1);
});

test("refuses an event name that would break the framing", () => {
  assert.throws(() => formatEvent("summary\ndata: x", {}), RangeError);
  assert.throws(() => formatEvent("Summary", {}), RangeError);
  assert.throws(() => formatEvent("", {}), RangeError);
});

test("refuses data that cannot be serialised", () => {
  assert.throws(() => formatEvent("summary", () => 1), TypeError);
});

test("a heartbeat is a comment the browser ignores", () => {
  assert.equal(heartbeat(), ": keep-alive\n\n");
});
