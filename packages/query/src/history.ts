/** Longest history a single request may cover. Matches the raw sample retention (R4). */
export const MAX_HISTORY_MS = 6 * 60 * 60 * 1000;

export interface HistoryRequest {
  /** Taken from the caller's verified identity, never from the URL alone (R5). */
  tenantId: string;
  machineId: string;
  /** Optional: restrict the result to one metric. */
  metric?: string;
  /** Start of the window, inclusive, in epoch milliseconds. */
  fromMs: number;
  /** End of the window, exclusive, in epoch milliseconds. */
  toMs: number;
}

export interface BuiltQuery {
  text: string;
  values: unknown[];
}

/** Shared checks for every read: identity present, window integer, ordered and at most six hours. */
export function validateRequest(request: Omit<HistoryRequest, "metric">): void {
  if (request.tenantId.length === 0) throw new RangeError("tenantId is required");
  if (request.machineId.length === 0) throw new RangeError("machineId is required");
  if (!Number.isInteger(request.fromMs) || !Number.isInteger(request.toMs)) {
    throw new RangeError("fromMs and toMs must be integers");
  }
  if (request.toMs <= request.fromMs) throw new RangeError("toMs must be after fromMs");
  if (request.toMs - request.fromMs > MAX_HISTORY_MS) {
    throw new RangeError("history requests cover at most six hours");
  }
}

/**
 * Builds the SQL for the raw history of one machine.
 * The tenant condition is always the first clause, and every value is a bound parameter.
 * Requests that are empty, inverted or longer than six hours are rejected before any SQL is built.
 */
export function buildHistoryQuery(request: HistoryRequest): BuiltQuery {
  validateRequest(request);

  const values: unknown[] = [request.tenantId, request.machineId, new Date(request.fromMs).toISOString(), new Date(request.toMs).toISOString()];
  let text =
    "SELECT metric, event_time, value, quality FROM samples " +
    "WHERE tenant_id = $1 AND machine_id = $2 AND event_time >= $3 AND event_time < $4";

  if (request.metric !== undefined) {
    values.push(request.metric);
    text += ` AND metric = $${values.length}`;
  }

  text += " ORDER BY event_time, metric";
  return { text, values };
}
