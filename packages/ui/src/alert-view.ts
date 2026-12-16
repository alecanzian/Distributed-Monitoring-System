import type { AcknowledgeRow, AlertRow, FailureReason } from "./client.js";

export type AlertState = "open" | "acknowledged";

/** Whether an alert still needs an operator. An alert is open until it has been acknowledged. */
export function alertState(alert: Pick<AlertRow, "acknowledged_at">): AlertState {
  return alert.acknowledged_at === null ? "open" : "acknowledged";
}

/** Returns the alerts with the one acknowledged in the list updated. The input is not changed. */
export function markAcknowledged(alerts: readonly AlertRow[], ack: AcknowledgeRow): AlertRow[] {
  return alerts.map((alert) =>
    alert.alert_id === ack.alert_id
      ? { ...alert, acknowledged_at: ack.acknowledged_at, acknowledged_by: ack.acknowledged_by }
      : alert,
  );
}

/** The message for a failed acknowledgement. A 404 means the alert is gone or was acknowledged already. */
export function acknowledgeFailure(failure: { reason: FailureReason; status?: number }): string {
  if (failure.status === 404) return "This alert is already acknowledged, or no longer exists.";
  if (failure.reason === "forbidden") return "Only operators can acknowledge alerts.";
  if (failure.reason === "unauthenticated") return "Your access was refused. Sign in again.";
  if (failure.reason === "network") return "Could not reach the server. Check your connection and try again.";
  return "The alert could not be acknowledged. Try again.";
}
