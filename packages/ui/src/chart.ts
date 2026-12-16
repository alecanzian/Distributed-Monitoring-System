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

/** The drawing area of a chart, in SVG units. */
export interface Plot {
  width: number;
  height: number;
}

/**
 * Places one time and value inside an extent shared by every drawn series, so equal
 * values sit at the same height. A flat extent sits in the middle of the area.
 */
export function placePoint(t: number, v: number, extent: Extent, plot: Plot): { x: number; y: number } {
  const x =
    extent.maxT === extent.minT ? plot.width / 2 : ((t - extent.minT) / (extent.maxT - extent.minT)) * plot.width;
  const y =
    extent.maxV === extent.minV
      ? plot.height / 2
      : plot.height - ((v - extent.minV) / (extent.maxV - extent.minV)) * plot.height;
  return { x, y };
}

/** A series as an SVG points string, scaled to the shared extent. */
export function plotPoints(points: readonly Point[], extent: Extent, plot: Plot): string {
  return points
    .map((p) => {
      const { x, y } = placePoint(p.t, p.value, extent, plot);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

/** Evenly spaced values from the minimum to the maximum, both included. */
export function valueTicks(minV: number, maxV: number, count: number): number[] {
  if (!Number.isInteger(count) || count < 2) throw new RangeError("a chart needs at least two ticks");
  if (!Number.isFinite(minV) || !Number.isFinite(maxV)) throw new RangeError("tick bounds must be finite");
  if (maxV === minV) return [minV];
  const step = (maxV - minV) / (count - 1);
  return Array.from({ length: count }, (_, i) => minV + i * step);
}

/** Three times across the extent: its start, its middle and its end. */
export function timeTicks(extent: Extent): number[] {
  return [extent.minT, (extent.minT + extent.maxT) / 2, extent.maxT];
}

/** The time under a horizontal position of the plot, clamped to the extent. */
export function timeAt(extent: Extent, x: number, plot: Plot): number {
  if (!Number.isFinite(plot.width) || plot.width <= 0) throw new RangeError("chart width must be positive");
  const fraction = Math.min(1, Math.max(0, x / plot.width));
  return extent.minT + fraction * (extent.maxT - extent.minT);
}

/** For each series with points, the point whose time is closest to t. */
export function nearestPoints(series: readonly MetricSeries[], t: number): { metric: string; point: Point }[] {
  const result: { metric: string; point: Point }[] = [];
  for (const s of series) {
    let best: Point | undefined;
    for (const p of s.points) {
      if (best === undefined || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    }
    if (best !== undefined) result.push({ metric: s.metric, point: best });
  }
  return result;
}

/** Formats an epoch-millisecond time as "YYYY-MM-DD HH:MM UTC", so dates are unambiguous across days. */
export function formatDateTime(t: number): string {
  return `${new Date(t).toISOString().slice(0, 10)} ${formatTime(t)}`;
}
