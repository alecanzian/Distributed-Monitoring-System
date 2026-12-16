import { MAX_SUMMARIES_PER_BATCH, SCHEMA_VERSION, SummaryBatch } from "@monitor/contracts";
import type { WindowSummary } from "./window.js";

export interface BuildOptions {
  tenantId: string;
  siteId: string;
  /** Prefix for batch ids. Each batch gets a unique suffix, so replays can be detected. */
  batchId: string;
  sentAtMs: number;
  summaries: WindowSummary[];
}

/**
 * Turns window summaries into contract-valid batches, split to the size limit.
 * Each batch is checked against the SummaryBatch contract before it is returned,
 * so an invalid summary throws here, and nothing invalid reaches the stream.
 */
export function toSummaryBatches(options: BuildOptions): SummaryBatch[] {
  const batches: SummaryBatch[] = [];

  for (let start = 0, index = 0; start < options.summaries.length; start += MAX_SUMMARIES_PER_BATCH, index++) {
    const chunk = options.summaries.slice(start, start + MAX_SUMMARIES_PER_BATCH);
    const candidate = {
      v: SCHEMA_VERSION,
      tenant_id: options.tenantId,
      site_id: options.siteId,
      batch_id: `${options.batchId}-${index}`,
      sent_at_ms: options.sentAtMs,
      summaries: chunk.map((summary) => ({
        v: SCHEMA_VERSION,
        tenant_id: options.tenantId,
        site_id: options.siteId,
        machine_id: summary.machine_id,
        metric: summary.metric,
        window_start_ms: summary.window_start_ms,
        window_ms: summary.window_ms,
        count: summary.count,
        bad_count: summary.bad_count,
        min: summary.min,
        max: summary.max,
        mean: summary.mean,
      })),
    };
    batches.push(SummaryBatch.parse(candidate));
  }

  return batches;
}
