/**
 * Reads a Prometheus node_exporter and maps it to percentage metrics (0..100), so real machines
 * fit the same chart scale as the simulated ones. Only gauges are used: no counter rates needed.
 */

export interface ExporterSeries {
  labels: Record<string, string>;
  value: number;
}

export type ExporterMetrics = Map<string, ExporterSeries[]>;

const LINE = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{[^}]*\})?\s+(\S+)/;
const LABEL = /([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g;

/** Parse the Prometheus text format. Comments and non-numeric values are skipped. */
export function parseExposition(text: string): ExporterMetrics {
  const out: ExporterMetrics = new Map();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const match = LINE.exec(line);
    if (!match) continue;
    const value = Number(match[3]);
    if (!Number.isFinite(value)) continue;
    const labels: Record<string, string> = {};
    for (const label of (match[2] ?? "").matchAll(LABEL)) labels[label[1]] = label[2];
    const series = out.get(match[1]) ?? [];
    series.push({ labels, value });
    out.set(match[1], series);
  }
  return out;
}

const clamp = (v: number) => Math.min(100, Math.max(0, v));

function first(metrics: ExporterMetrics, name: string, keep?: (labels: Record<string, string>) => boolean): number | undefined {
  return (metrics.get(name) ?? []).find((s) => !keep || keep(s.labels))?.value;
}

/** The percentage metrics derived from one scrape. A metric is omitted when its inputs are missing. */
export function canonicalPercentages(metrics: ExporterMetrics): Record<string, number> {
  const out: Record<string, number> = {};

  const cpus = new Set((metrics.get("node_cpu_seconds_total") ?? []).map((s) => s.labels.cpu)).size;
  const load = first(metrics, "node_load1");
  if (load !== undefined && cpus > 0) out.cpu_load_pct = clamp((load / cpus) * 100);

  const memTotal = first(metrics, "node_memory_MemTotal_bytes");
  const memAvail = first(metrics, "node_memory_MemAvailable_bytes");
  if (memTotal && memAvail !== undefined) out.memory_used_pct = clamp((1 - memAvail / memTotal) * 100);

  const swapTotal = first(metrics, "node_memory_SwapTotal_bytes");
  const swapFree = first(metrics, "node_memory_SwapFree_bytes");
  if (swapTotal && swapFree !== undefined) out.swap_used_pct = clamp((1 - swapFree / swapTotal) * 100);

  const isRoot = (labels: Record<string, string>) => labels.mountpoint === "/";
  const diskSize = first(metrics, "node_filesystem_size_bytes", isRoot);
  const diskFree = first(metrics, "node_filesystem_avail_bytes", isRoot);
  if (diskSize && diskFree !== undefined) out.disk_root_used_pct = clamp((1 - diskFree / diskSize) * 100);

  return out;
}
