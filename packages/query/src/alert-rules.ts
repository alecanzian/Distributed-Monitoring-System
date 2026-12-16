export type Comparator = ">" | "<";

/** A threshold on one metric. A rule belongs to one tenant; the tenant is set when it is stored. */
export interface AlertRule {
  metric: string;
  comparator: Comparator;
  threshold: number;
}

const COMPARATORS: readonly Comparator[] = [">", "<"];
const MAX_METRIC_LENGTH = 200;

/** Checks a rule from untrusted input and returns it in its typed form. Invalid rules are refused. */
export function parseRule(input: unknown): AlertRule {
  if (typeof input !== "object" || input === null) throw new RangeError("rule must be an object");
  const { metric, comparator, threshold } = input as Record<string, unknown>;

  if (typeof metric !== "string" || metric.length === 0 || metric.length > MAX_METRIC_LENGTH) {
    throw new RangeError("metric must be a non-empty name of at most 200 characters");
  }
  if (typeof comparator !== "string" || !COMPARATORS.includes(comparator as Comparator)) {
    throw new RangeError('comparator must be ">" or "<"');
  }
  if (typeof threshold !== "number" || !Number.isFinite(threshold)) {
    throw new RangeError("threshold must be a finite number");
  }
  return { metric, comparator: comparator as Comparator, threshold };
}

/**
 * Whether a metric's latest mean crosses the rule. A value exactly at the threshold does not
 * trigger, and a window with no good samples (a null mean) never triggers.
 */
export function isTriggered(rule: AlertRule, mean: number | null): boolean {
  if (mean === null || !Number.isFinite(mean)) return false;
  return rule.comparator === ">" ? mean > rule.threshold : mean < rule.threshold;
}
