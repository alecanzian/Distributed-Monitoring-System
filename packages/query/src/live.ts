/** Parameters for reading the summaries stored after a cursor. */
export interface LiveRequest {
  /** Taken from the caller's verified identity, never from the URL alone (R5). */
  tenantId: string;
  machineId: string;
  /**
   * Only summaries stored after this timestamp are returned. The stream passes back the
   * text the database gave for the last row it sent, so no precision is lost.
   */
  after: string;
}

import type { BuiltQuery } from "./history.js";

/** ISO 8601, or the text PostgreSQL returns for timestamptz, with an optional offset. */
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}(:?\d{2})?)?$/;

/**
 * Builds the query for summaries stored since the cursor. It orders by the time they were
 * stored, not by their window start, so a late-arriving window is still delivered.
 * The tenant condition is always the first clause, and every value is a bound parameter.
 */
export function buildLiveQuery(request: LiveRequest): BuiltQuery {
  if (request.tenantId.length === 0) throw new RangeError("tenantId is required");
  if (request.machineId.length === 0) throw new RangeError("machineId is required");
  if (!TIMESTAMP.test(request.after)) throw new RangeError("after must be a timestamp");

  return {
    text:
      "SELECT metric, window_start, sample_count, bad_count, min, max, mean, " +
      "received_at::text AS cursor FROM summaries " +
      "WHERE tenant_id = $1 AND machine_id = $2 AND window_ms = 60000 " +
      "AND received_at > $3::timestamptz " +
      "ORDER BY received_at, metric",
    values: [request.tenantId, request.machineId, request.after],
  };
}
