import { describe, expect, it } from "vitest";
import { canonicalPercentages, parseExposition } from "../../src/core/exporter.js";

const SAMPLE = `
# HELP node_load1 1m load average.
# TYPE node_load1 gauge
node_load1 2
# TYPE node_cpu_seconds_total counter
node_cpu_seconds_total{cpu="0",mode="idle"} 100
node_cpu_seconds_total{cpu="0",mode="user"} 10
node_cpu_seconds_total{cpu="1",mode="idle"} 90
node_memory_MemTotal_bytes 8000
node_memory_MemAvailable_bytes 2000
node_memory_SwapTotal_bytes 1000
node_memory_SwapFree_bytes 750
node_filesystem_size_bytes{device="/dev/sda1",fstype="ext4",mountpoint="/"} 100
node_filesystem_avail_bytes{device="/dev/sda1",fstype="ext4",mountpoint="/"} 40
node_filesystem_size_bytes{device="tmpfs",fstype="tmpfs",mountpoint="/run"} 10
node_filesystem_avail_bytes{device="tmpfs",fstype="tmpfs",mountpoint="/run"} 10
node_weird NaN
`;

describe("parseExposition", () => {
  it("reads names, labels and values, and skips comments and non-numeric values", () => {
    const metrics = parseExposition(SAMPLE);
    expect(metrics.get("node_load1")).toEqual([{ labels: {}, value: 2 }]);
    expect(metrics.get("node_cpu_seconds_total")).toHaveLength(3);
    expect(metrics.get("node_cpu_seconds_total")?.[0].labels).toEqual({ cpu: "0", mode: "idle" });
    expect(metrics.has("node_weird")).toBe(false);
  });
});

describe("canonicalPercentages", () => {
  it("maps the host gauges to percentages", () => {
    const pct = canonicalPercentages(parseExposition(SAMPLE));
    expect(pct.cpu_load_pct).toBe(100); // load 2 on 2 CPUs
    expect(pct.memory_used_pct).toBe(75); // 1 - 2000/8000
    expect(pct.swap_used_pct).toBe(25); // 1 - 750/1000
    expect(pct.disk_root_used_pct).toBe(60); // only mountpoint "/" counts
  });

  it("clamps to 0..100 and omits metrics whose inputs are missing", () => {
    const pct = canonicalPercentages(parseExposition("node_load1 50\nnode_cpu_seconds_total{cpu=\"0\"} 1\n"));
    expect(pct).toEqual({ cpu_load_pct: 100 });
    expect(canonicalPercentages(parseExposition(""))).toEqual({});
  });
});
