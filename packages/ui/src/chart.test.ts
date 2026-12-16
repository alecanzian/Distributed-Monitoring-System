import { test } from "node:test";
import assert from "node:assert/strict";
import { extentOf, formatTime, scalePoints } from "./chart.js";

const parse = (s: string) => s.split(" ").map((pair) => pair.split(",").map(Number) as [number, number]);

test("returns nothing for no points", () => {
  assert.equal(scalePoints([], 100, 50), "");
});

test("places time left to right", () => {
  const xs = parse(
    scalePoints(
      [
        { t: 0, value: 1 },
        { t: 50, value: 2 },
        { t: 100, value: 3 },
      ],
      200,
      100,
    ),
  ).map(([x]) => x);
  assert.deepEqual(xs, [0, 100, 200]);
});

test("draws higher values nearer the top", () => {
  const ys = parse(
    scalePoints(
      [
        { t: 0, value: 10 },
        { t: 1, value: 20 },
      ],
      100,
      100,
    ),
  ).map(([, y]) => y);
  assert.equal(ys[0], 100);
  assert.equal(ys[1], 0);
});

test("draws a flat series through the middle", () => {
  const ys = parse(
    scalePoints(
      [
        { t: 0, value: 5 },
        { t: 1, value: 5 },
      ],
      100,
      100,
    ),
  ).map(([, y]) => y);
  assert.deepEqual(ys, [50, 50]);
});

test("draws a single point in the middle of the area", () => {
  assert.equal(scalePoints([{ t: 123, value: 7 }], 100, 60), "50.0,30.0");
});

test("rejects a chart with no area", () => {
  assert.throws(() => scalePoints([{ t: 0, value: 1 }], 0, 10), RangeError);
  assert.throws(() => scalePoints([{ t: 0, value: 1 }], 10, Number.NaN), RangeError);
});

test("finds the time and value range across series", () => {
  assert.equal(extentOf([]), null);
  assert.deepEqual(
    extentOf([
      { metric: "a", points: [{ t: 10, value: 1 }, { t: 30, value: 5 }] },
      { metric: "b", points: [{ t: 5, value: -2 }] },
    ]),
    { minT: 5, maxT: 30, minV: -2, maxV: 5 },
  );
});

test("formats times as UTC hours and minutes", () => {
  assert.equal(formatTime(Date.parse("2026-01-01T13:05:00Z")), "13:05 UTC");
});
