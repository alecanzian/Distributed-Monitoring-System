import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extentOf,
  formatDateTime,
  formatTime,
  nearestPoints,
  placePoint,
  plotPoints,
  scalePoints,
  timeAt,
  timeTicks,
  valueTicks,
} from "./chart.js";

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

test("series share one scale, so equal values sit at the same height", () => {
  const extent = { minT: 0, maxT: 100, minV: 0, maxV: 100 };
  const plot = { width: 200, height: 100 };
  assert.equal(plotPoints([{ t: 0, value: 50 }], extent, plot), "0.0,50.0");
  assert.equal(plotPoints([{ t: 100, value: 50 }], extent, plot), "200.0,50.0");
});

test("a flat shared extent sits in the middle of the plot", () => {
  const extent = { minT: 5, maxT: 5, minV: 7, maxV: 7 };
  assert.deepEqual(placePoint(5, 7, extent, { width: 100, height: 40 }), { x: 50, y: 20 });
});

test("value ticks are evenly spaced and include both ends", () => {
  assert.deepEqual(valueTicks(0, 100, 5), [0, 25, 50, 75, 100]);
});

test("a flat range has one value tick, and fewer than two ticks is refused", () => {
  assert.deepEqual(valueTicks(5, 5, 4), [5]);
  assert.throws(() => valueTicks(0, 10, 1), RangeError);
});

test("time ticks are the start, the middle and the end", () => {
  assert.deepEqual(timeTicks({ minT: 0, maxT: 60, minV: 0, maxV: 0 }), [0, 30, 60]);
});

test("the time under the cursor is scaled and clamped to the extent", () => {
  const extent = { minT: 0, maxT: 100, minV: 0, maxV: 0 };
  assert.equal(timeAt(extent, 50, { width: 200, height: 10 }), 25);
  assert.equal(timeAt(extent, -10, { width: 200, height: 10 }), 0);
  assert.equal(timeAt(extent, 500, { width: 200, height: 10 }), 100);
});

test("the nearest point of each series is picked, and an empty series is skipped", () => {
  const series = [
    {
      metric: "a",
      points: [
        { t: 0, value: 1 },
        { t: 60, value: 2 },
        { t: 120, value: 3 },
      ],
    },
    { metric: "b", points: [] },
  ];
  assert.deepEqual(nearestPoints(series, 70), [{ metric: "a", point: { t: 60, value: 2 } }]);
});

test("formats a date and time in UTC", () => {
  assert.equal(formatDateTime(Date.UTC(2026, 11, 16, 18, 5)), "2026-12-16 18:05 UTC");
});
