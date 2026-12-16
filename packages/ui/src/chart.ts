import type { MetricSeries, Point } from "./series.js";

/**
 * Converts one metric's points into the "x,y x,y" string an SVG polyline takes.
 * Time runs left to right and higher values sit higher on the chart. A flat series
 * (one point, or all values equal) is drawn through the middle of the area.
 */
export function scalePoints(points: readonly Point[], width: number, height: number): string {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new RangeError("chart width and height must be positive");
  }
  if (points.length === 0) return "";

  let minT = Infinity;
  let maxT = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of points) {
    minT = Math.min(minT, p.t);
    maxT = Math.max(maxT, p.t);
    minV = Math.min(minV, p.value);
    maxV = Math.max(maxV, p.value);
  }

  const x = (t: number): number => (maxT === minT ? width / 2 : ((t - minT) / (maxT - minT)) * width);
  const y = (v: number): number => (maxV === minV ? height / 2 : height - ((v - minV) / (maxV - minV)) * height);

  return points.map((p) => `${x(p.t).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
}

export interface Extent {
  minT: number;
  maxT: number;
  minV: number;
  maxV: number;
}

/** The time and value range covered by a set of series, or null when there is nothing to cover. */
export function extentOf(series: readonly MetricSeries[]): Extent | null {
  let result: Extent | null = null;
  for (const s of series) {
    for (const p of s.points) {
      if (result === null) {
        result = { minT: p.t, maxT: p.t, minV: p.value, maxV: p.value };
      } else {
        result.minT = Math.min(result.minT, p.t);
        result.maxT = Math.max(result.maxT, p.t);
        result.minV = Math.min(result.minV, p.value);
        result.maxV = Math.max(result.maxV, p.value);
      }
    }
  }
  return result;
}

/** Formats an epoch-millisecond time as "HH:MM UTC", so labels do not depend on the browser's locale. */
export function formatTime(t: number): string {
  return `${new Date(t).toISOString().slice(11, 16)} UTC`;
}
