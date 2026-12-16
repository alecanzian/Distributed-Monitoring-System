import { SummaryBatch, type Sample } from "@monitor/contracts";
import type { Outbox } from "./outbox.js";
import type { Envelope } from "./transport.js";
import { toSummaryBatches } from "./summary-batch.js";
import { summarize } from "./window.js";

export interface QueueOptions {
  /** The only site this runner may handle. Samples from any other site are refused (R5). */
  siteId: string;
  windowMs: number;
  /** Prefix for batch ids. Each batch adds its own suffix. */
  batchIdPrefix: string;
  sentAtMs: number;
}

/**
 * Summarizes raw samples and queues the result as envelopes, one per batch.
 * Samples are grouped by tenant, because a batch belongs to exactly one tenant (R5).
 * Returns the number of envelopes queued.
 */
export function queueSummaries(
  samples: Iterable<Sample>,
  options: QueueOptions,
  outbox: Outbox<Envelope>,
): number {
  const byTenant = new Map<string, Sample[]>();
  for (const sample of samples) {
    if (sample.site_id !== options.siteId) {
      throw new Error(`sample from site ${sample.site_id} refused by runner for ${options.siteId}`);
    }
    const group = byTenant.get(sample.tenant_id) ?? [];
    group.push(sample);
    byTenant.set(sample.tenant_id, group);
  }

  let queued = 0;
  for (const [tenantId, tenantSamples] of byTenant) {
    const batches = toSummaryBatches({
      tenantId,
      siteId: options.siteId,
      batchId: `${options.batchIdPrefix}-${tenantId}`,
      sentAtMs: options.sentAtMs,
      summaries: summarize(tenantSamples, options.windowMs),
    });
    for (const batch of batches) {
      outbox.push({ tenant_id: tenantId, site_id: options.siteId, body: JSON.stringify(batch) });
      queued += 1;
    }
  }
  return queued;
}

export { SummaryBatch };
