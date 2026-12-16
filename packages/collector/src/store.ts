import type { SummaryBatch } from "@monitor/contracts";

/** The part of a database client the collector needs. The Postgres client implements it. */
export interface Queryable {
  query(text: string, values: unknown[]): Promise<unknown>;
}

const COLUMNS = [
  "tenant_id",
  "site_id",
  "machine_id",
  "metric",
  "window_start",
  "window_ms",
  "sample_count",
  "bad_count",
  "min",
  "max",
  "mean",
  "batch_id",
] as const;

/**
 * Builds one multi-row INSERT for a batch. Each value is a bound parameter, never part of the SQL text.
 * A summary already stored (same tenant, machine, metric, window) is skipped, so a replay is harmless.
 */
export function buildSummaryInsert(batch: SummaryBatch): { text: string; values: unknown[] } {
  const values: unknown[] = [];
  const rows = batch.summaries.map((summary) => {
    const offset = values.length;
    values.push(
      summary.tenant_id,
      summary.site_id,
      summary.machine_id,
      summary.metric,
      new Date(summary.window_start_ms).toISOString(),
      summary.window_ms,
      summary.count,
      summary.bad_count,
      summary.min,
      summary.max,
      summary.mean,
      batch.batch_id,
    );
    const placeholders = COLUMNS.map((_, i) => `$${offset + i + 1}`);
    return `(${placeholders.join(", ")})`;
  });

  const text =
    `INSERT INTO summaries (${COLUMNS.join(", ")}) VALUES ${rows.join(", ")} ` +
    "ON CONFLICT (tenant_id, machine_id, metric, window_ms, window_start) DO NOTHING";
  return { text, values };
}

/** Stores every summary in the batch in one statement. */
export async function storeSummaries(db: Queryable, batch: SummaryBatch): Promise<void> {
  const { text, values } = buildSummaryInsert(batch);
  await db.query(text, values);
}
