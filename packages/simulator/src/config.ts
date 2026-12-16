import { z } from "zod";

/**
 * Simulator settings, read from environment variables and validated at startup.
 * A bad value stops the process before any output is produced.
 */
export const SimConfig = z.object({
  SIM_TENANT_ID: z.string().min(1).default("tenant-a"),
  SIM_SITE_ID: z.string().min(1).default("site-1"),
  /** U2: a tenant has at most 200 machines. */
  SIM_MACHINES: z.coerce.number().int().min(1).max(200).default(10),
  /** A2: 50 metrics per machine. */
  SIM_METRICS: z.coerce.number().int().min(1).max(500).default(50),
  /** A1: one sample round every 10 s. */
  SIM_INTERVAL_MS: z.coerce.number().int().min(100).default(10_000),
  SIM_TICKS: z.coerce.number().int().min(1).default(6),
  SIM_SEED: z.coerce.number().int().default(42),
});
export type SimConfig = z.infer<typeof SimConfig>;
