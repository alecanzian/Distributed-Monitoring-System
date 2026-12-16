import { z } from "zod";

/**
 * Wire format version. Bump it when the shape changes incompatibly, so agents
 * and the central collector can run one version apart during rollouts.
 */
export const SCHEMA_VERSION = 1 as const;

/** Quality flag reported by the driver for each value (C1: drivers decide what "good" means). */
export const Quality = z.enum(["good", "uncertain", "bad"]);
export type Quality = z.infer<typeof Quality>;

/**
 * One metric value for one machine at one event time.
 * `seq` is the per-machine sequence number, used to detect gaps and duplicates after replay.
 */
export const Sample = z.object({
  v: z.literal(SCHEMA_VERSION),
  tenant_id: z.string().min(1),
  site_id: z.string().min(1),
  machine_id: z.string().min(1),
  machine_type: z.string().min(1),
  metric: z.string().min(1),
  value: z.number().finite(),
  quality: Quality,
  event_time_ms: z.number().int().nonnegative(),
  seq: z.number().int().nonnegative(),
});
export type Sample = z.infer<typeof Sample>;
