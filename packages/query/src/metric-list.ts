import type { BuiltQuery } from "./history.js";

export const DEFAULT_METRIC_LIMIT = 500;
export const MAX_METRIC_LIMIT = 1000;

export interface ListMetricsRequest {
  /** Taken from the caller's verified identity, never from the URL alone (R5). */
  tenantId: string;
  /** Only metrics stored at or after this time, in epoch milliseconds, are listed. */
  sinceMs: number;
  limit?: number;
}

/**
 * Builds the query that lists the distinct metric names one tenant has stored since a time.
 * Used to choose an alert rule's metric, so only metrics that actually arrive can be picked.
 */
export function buildListMetricsQuery(request: ListMetricsRequest): BuiltQuery {
  if (request.tenantId.length === 0) throw new RangeError("tenantId is required");
  if (!Number.isFinite(request.sinceMs)) throw new RangeError("sinceMs must be a finite time");
  const limit = request.limit ?? DEFAULT_METRIC_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_METRIC_LIMIT) {
    throw new RangeError(`limit must be a whole number from 1 to ${MAX_METRIC_LIMIT}`);
  }

  return {
    text:
      "SELECT DISTINCT metric FROM summaries " +
      "WHERE tenant_id = $1 AND window_start >= $2::timestamptz ORDER BY metric LIMIT $3",
    values: [request.tenantId, new Date(request.sinceMs).toISOString(), limit],
  };
}
