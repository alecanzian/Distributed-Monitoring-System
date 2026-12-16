import { validateRequest, type BuiltQuery, type HistoryRequest } from "./history.js";

/**
 * Builds the SQL for the drill-down of one machine: the latest sample of each metric
 * inside the window. The tenant condition is the first clause, as in the history query,
 * and every value is a bound parameter.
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
    "SELECT DISTINCT ON (metric) metric, event_time, value, quality FROM samples " +
    "WHERE tenant_id = $1 AND machine_id = $2 AND event_time >= $3 AND event_time < $4 " +
    "ORDER BY metric, event_time DESC";
  return { text, values };
}
