import { z } from "zod";
import { SCHEMA_VERSION } from "./sample.js";

/** Upper bound per summary batch, matching the raw sample batch limit. */
export const MAX_SUMMARIES_PER_BATCH = 1000;

/**
 * Statistics for one metric of one machine over one time window, as produced by the site aggregator.
 * If every sample in the window is bad, min, max and mean are null.
 */
export const WindowSummary = z
  .object({
    v: z.literal(SCHEMA_VERSION),
    tenant_id: z.string().min(1),
    site_id: z.string().min(1),
    machine_id: z.string().min(1),
    metric: z.string().min(1),
    window_start_ms: z.number().int().nonnegative(),
    window_ms: z.number().int().positive(),
    count: z.number().int().nonnegative(),
    bad_count: z.number().int().nonnegative(),
    min: z.number().finite().nullable(),
    max: z.number().finite().nullable(),
    mean: z.number().finite().nullable(),
  })
  .superRefine((summary, ctx) => {
    if (summary.bad_count > summary.count) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["bad_count"], message: "bad_count cannot exceed count" });
    }
    const hasValues = summary.count - summary.bad_count > 0;
    const statsPresent = summary.min !== null && summary.max !== null && summary.mean !== null;
    if (hasValues !== statsPresent) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["min"],
        message: "min, max and mean must be present exactly when some samples are not bad",
      });
    }
  });
export type WindowSummary = z.infer<typeof WindowSummary>;

/**
 * A group of summaries sent from one site in one message.
 * Like Batch, every summary must belong to the batch's tenant and site (R5).
 */
export const SummaryBatch = z
  .object({
    v: z.literal(SCHEMA_VERSION),
    tenant_id: z.string().min(1),
    site_id: z.string().min(1),
    batch_id: z.string().min(1),
    sent_at_ms: z.number().int().nonnegative(),
    summaries: z.array(WindowSummary).min(1).max(MAX_SUMMARIES_PER_BATCH),
  })
  .superRefine((batch, ctx) => {
    batch.summaries.forEach((summary, index) => {
      if (summary.tenant_id !== batch.tenant_id || summary.site_id !== batch.site_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["summaries", index],
          message: "summary tenant_id/site_id must match the batch",
        });
      }
    });
  });
export type SummaryBatch = z.infer<typeof SummaryBatch>;
