import type { SummaryBatch } from "@monitor/contracts";
import {
  buildStoreAlertsQuery,
  fireAlerts,
  MAX_ALERTS_PER_INSERT,
  parseRule,
  type StoredRule,
  type WindowMean,
} from "@monitor/alerting";
import type { Queryable } from "./store.js";

/** Alerts are evaluated on one-minute windows, the same resolution the history view reads. */
export const ALERT_WINDOW_MS = 60_000;

const LOAD_RULES = "SELECT rule_id, metric, comparator, threshold FROM alert_rules WHERE tenant_id = $1";

/**
 * Loads one tenant's rules. A row that does not pass the rule checks is skipped rather than
 * blocking the stream: the table's CHECK constraints make that unreachable in practice.
 */
export async function loadRules(db: Queryable, tenantId: string): Promise<StoredRule[]> {
  const result = (await db.query(LOAD_RULES, [tenantId])) as { rows?: unknown[] } | undefined;
  const rules: StoredRule[] = [];
  for (const row of result?.rows ?? []) {
    const record = row as Record<string, unknown>;
    if (typeof record.rule_id !== "string") continue;
    try {
      const rule = parseRule({
        metric: record.metric,
        comparator: record.comparator,
        threshold: Number(record.threshold),
      });
      rules.push({ ruleId: record.rule_id, ...rule });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return rules;
}

/**
 * Evaluates the alert rules of a stored batch and stores what fires. Runs after the summaries
 * are stored, so a failure here leaves the message unacknowledged and it is redelivered: the
 * summaries are skipped as already stored and the alerts are skipped by their unique key.
 * Returns how many alerts fired.
 */
export async function fireAlertsForBatch(db: Queryable, batch: SummaryBatch): Promise<number> {
  const windows: WindowMean[] = batch.summaries
    .filter((summary) => summary.window_ms === ALERT_WINDOW_MS)
    .map((summary) => ({
      machineId: summary.machine_id,
      metric: summary.metric,
      windowStart: new Date(summary.window_start_ms).toISOString(),
      mean: summary.mean,
    }));
  if (windows.length === 0) return 0;

  const rules = await loadRules(db, batch.tenant_id);
  if (rules.length === 0) return 0;

  const fired = fireAlerts(rules, windows);
  for (let start = 0; start < fired.length; start += MAX_ALERTS_PER_INSERT) {
    const query = buildStoreAlertsQuery({
      tenantId: batch.tenant_id,
      alerts: fired.slice(start, start + MAX_ALERTS_PER_INSERT),
    });
    await db.query(query.text, query.values);
  }
  return fired.length;
}
