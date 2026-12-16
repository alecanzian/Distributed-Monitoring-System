import { validateRequest, type BuiltQuery, type HistoryRequest } from "./history.js";

/**
 * Builds the SQL for the drill-down of one machine: the latest one-minute summary of each
 * metric inside the window. It reads the summaries the site pipeline stores, like the history
 * query does. The tenant condition is the first clause, and every value is a bound parameter.
 */
export function buildSnapshotQuery(request: Omit<HistoryRequest, "metric">): BuiltQuery {
  validateRequest(request);
  const values: unknown[] = [
    request.tenantId,
    request.machineId,
    new Date(request.fromMs).toISOString(),
    new Date(request.toMs).toISOString(),
  ];
  const text =
    "SELECT DISTINCT ON (metric) metric, window_start AS event_time, mean AS value, 'good' AS quality FROM summaries " +
    "WHERE tenant_id = $1 AND machine_id = $2 AND window_start >= $3 AND window_start < $4 " +
    "AND window_ms = 60000 AND mean IS NOT NULL " +
    "ORDER BY metric, window_start DESC";
  return { text, values };
}
