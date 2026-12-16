import type { FailureReason, NewRule } from "./client.js";

export interface RuleDraft {
  metric: string;
  comparator: ">" | "<";
  /** The threshold as typed, before it is read as a number. */
  threshold: string;
}

export type RuleCheck = { ok: true; rule: NewRule } | { ok: false; message: string };

/**
 * Checks a rule before it is sent. The metric must be one the tenant actually stores, and the
 * threshold must read as a finite number.
 */
export function checkRule(draft: RuleDraft, metrics: readonly string[]): RuleCheck {
  if (draft.metric.length === 0 || !metrics.includes(draft.metric)) {
    return { ok: false, message: "Choose a metric from the list." };
  }
  const text = draft.threshold.trim();
  const threshold = text.length === 0 ? Number.NaN : Number(text);
  if (!Number.isFinite(threshold)) return { ok: false, message: "Enter a number for the threshold." };
  return { ok: true, rule: { metric: draft.metric, comparator: draft.comparator, threshold } };
}

/** The message for a rule the server did not store. */
export function ruleFailure(failure: { reason: FailureReason; status?: number }): string {
  if (failure.reason === "forbidden") return "Only operators can create alert rules.";
  if (failure.status === 400) return "The rule was not accepted. Check the metric and the threshold.";
  if (failure.reason === "unauthenticated") return "Your access was refused. Sign in again.";
  if (failure.reason === "network") return "Could not reach the server. Check your connection and try again.";
  return "The rule could not be saved. Try again.";
}
