import { isTriggered, type AlertRule } from "./alert-rules.js";

/** A stored rule, with the id that a fired alert refers to. */
export interface StoredRule extends AlertRule {
  ruleId: string;
}

/** One window's mean for one machine and metric, as the evaluator reads it. */
export interface WindowMean {
  machineId: string;
  metric: string;
  windowStart: string;
  /** Null when every sample in the window was bad. Such a window never fires. */
  mean: number | null;
}

export interface FiredAlert {
  ruleId: string;
  machineId: string;
  metric: string;
  windowStart: string;
  value: number;
}

/**
 * Decides which windows fire an alert. A window fires when a rule on its metric is triggered by
 * its mean. Windows with no good data never fire. This only decides; storing the alerts, and
 * not storing one twice, is the store's job.
 */
export function fireAlerts(rules: readonly StoredRule[], windows: readonly WindowMean[]): FiredAlert[] {
  const fired: FiredAlert[] = [];
  for (const window of windows) {
    if (window.mean === null) continue;
    for (const rule of rules) {
      if (rule.metric !== window.metric) continue;
      if (!isTriggered(rule, window.mean)) continue;
      fired.push({
        ruleId: rule.ruleId,
        machineId: window.machineId,
        metric: window.metric,
        windowStart: window.windowStart,
        value: window.mean,
      });
    }
  }
  return fired;
}
