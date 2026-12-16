import { z } from "zod";
import { Sample, SCHEMA_VERSION } from "./sample.js";

/** Upper bound per batch, so one message stays small enough for the broker and for replay pacing. */
export const MAX_SAMPLES_PER_BATCH = 1000;

/**
 * A group of samples sent from one site in one message.
 * `batch_id` is unique per batch and lets the collector drop duplicates when a replay is retried.
 * Every sample must belong to the batch's tenant and site (R5: tenant isolation).
 */
export const Batch = z
  .object({
    v: z.literal(SCHEMA_VERSION),
    tenant_id: z.string().min(1),
    site_id: z.string().min(1),
    batch_id: z.string().min(1),
    sent_at_ms: z.number().int().nonnegative(),
    samples: z.array(Sample).min(1).max(MAX_SAMPLES_PER_BATCH),
  })
  .superRefine((batch, ctx) => {
    batch.samples.forEach((sample, index) => {
      if (sample.tenant_id !== batch.tenant_id || sample.site_id !== batch.site_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["samples", index],
          message: "sample tenant_id/site_id must match the batch",
        });
      }
    });
  });
export type Batch = z.infer<typeof Batch>;
