import type { FiredAlert } from "./alert-firing.js";

/** A parameterised statement and its values. The database client takes these two. */
export interface SqlQuery {
  text: string;
  values: unknown[];
}

/** Largest number of alerts one insert may carry. Bigger sets are split by the caller. */
export const MAX_ALERTS_PER_INSERT = 500;

const COLUMNS = 7;

export interface StoreAlertsRequest {
  /** Taken from the caller's verified identity, never from a stored alert (R5). */
  tenantId: string;
  alerts: readonly FiredAlert[];
}

/**
 * Builds one insert for a set of fired alerts. A replayed window is skipped: the unique key on
 * rule, machine and window makes the second insert a no-op, so an alert never fires twice.
 * Every value is a bound parameter.
 */
export function buildStoreAlertsQuery(request: StoreAlertsRequest): SqlQuery {
  if (request.tenantId.length === 0) throw new RangeError("tenantId is required");
  if (request.alerts.length === 0) throw new RangeError("at least one alert is required");
  if (request.alerts.length > MAX_ALERTS_PER_INSERT) {
    throw new RangeError(`at most ${MAX_ALERTS_PER_INSERT} alerts per insert`);
  }

  const values: unknown[] = [];
  const rows = request.alerts.map((alert, index) => {
    const base = index * COLUMNS;
    values.push(request.tenantId, alert.ruleId, alert.machineId, alert.metric, alert.windowStart, alert.value, new Date().toISOString());
    const placeholders = Array.from({ length: COLUMNS }, (_, offset) => `$${base + offset + 1}`);
    return `(${placeholders.join(", ")})`;
  });

  return {
    text:
      "INSERT INTO alerts (tenant_id, rule_id, machine_id, metric, window_start, value, fired_at) " +
      `VALUES ${rows.join(", ")} ` +
      "ON CONFLICT (rule_id, machine_id, window_start) DO NOTHING",
    values,
  };
}
