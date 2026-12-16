import type { AlertRow } from "./client.js";

export type AlertState = "open" | "acknowledged";

/** Whether an alert still needs an operator. An alert is open until it has been acknowledged. */
export function alertState(alert: Pick<AlertRow, "acknowledged_at">): AlertState {
  return alert.acknowledged_at === null ? "open" : "acknowledged";
}
