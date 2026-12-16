import type { BuiltQuery } from "./history.js";
import { parseRule } from "@monitor/alerting";

export interface CreateRuleRequest {
  /** Taken from the caller's verified identity, never from the URL alone (R5). */
  tenantId: string;
  /** The rule as sent by the caller. It is checked before anything is stored. */
  rule: unknown;
}

/**
 * Builds the insert that stores one alert rule for the caller's tenant. The rule is checked
 * with the same rules as the evaluator, so an invalid rule is refused before the database is asked.
 * Every value is a bound parameter.
 */
export function buildCreateRuleQuery(request: CreateRuleRequest): BuiltQuery {
  if (request.tenantId.length === 0) throw new RangeError("tenantId is required");
  const rule = parseRule(request.rule);

  return {
    text:
      "INSERT INTO alert_rules (tenant_id, metric, comparator, threshold) " +
      "VALUES ($1, $2, $3, $4) " +
      "RETURNING rule_id, metric, comparator, threshold",
    values: [request.tenantId, rule.metric, rule.comparator, rule.threshold],
  };
}
