import type { BuiltQuery } from "./history.js";

export const DEFAULT_ALERT_LIMIT = 50;
export const MAX_ALERT_LIMIT = 200;

export interface ListAlertsRequest {
  /** Taken from the caller's verified identity, never from the URL alone (R5). */
  tenantId: string;
  /** How many of the newest alerts to return. */
  limit?: number;
}

/**
 * Builds the query that lists one tenant's alerts, newest first. Only alerts of the caller's
 * tenant are read, and the limit is bounded so one request cannot pull the whole table.
 */
export function buildListAlertsQuery(request: ListAlertsRequest): BuiltQuery {
  if (request.tenantId.length === 0) throw new RangeError("tenantId is required");
  const limit = request.limit ?? DEFAULT_ALERT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ALERT_LIMIT) {
    throw new RangeError(`limit must be a whole number from 1 to ${MAX_ALERT_LIMIT}`);
  }

  return {
    text:
      "SELECT alert_id, rule_id, machine_id, metric, window_start, value, fired_at, acknowledged_at, acknowledged_by " +
      "FROM alerts WHERE tenant_id = $1 ORDER BY fired_at DESC LIMIT $2",
    values: [request.tenantId, limit],
  };
}
