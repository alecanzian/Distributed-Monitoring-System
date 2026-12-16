import { useCallback, useEffect, useState } from "react";
import type { AlertRow, ApiClient, ApiResult, FailureReason } from "./client.js";
import { alertState } from "./alert-view.js";
import { formatDateTime } from "./chart.js";

const MESSAGES: Record<FailureReason, string> = {
  unauthenticated: "Your access was refused. Sign in again.",
  forbidden: "You do not have access to alerts.",
  "bad-request": "The alerts request was not accepted.",
  "server-error": "The alerts could not be loaded. Try again.",
  network: "The alerts could not be loaded. Check your connection and try again.",
};

type View =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; alerts: AlertRow[] };

/** Lists the tenant's fired alerts, newest first, with whether each one is still open. */
export function AlertsPanel({ client }: { client: ApiClient }) {
  const [view, setView] = useState<View>({ kind: "loading" });

  const load = useCallback(async () => {
    setView({ kind: "loading" });
    const result: ApiResult<AlertRow[]> = await client.alerts({ limit: 100 });
    setView(result.ok ? { kind: "ready", alerts: result.data } : { kind: "failed", message: MESSAGES[result.reason] });
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="card">
      <div className="toolbar">
        <h2 className="section-title">Alerts</h2>
        <button type="button" onClick={() => void load()} disabled={view.kind === "loading"}>
          Refresh
        </button>
      </div>

      {view.kind === "loading" && <p className="muted">Loading…</p>}
      {view.kind === "failed" && <p role="alert" className="error-text">{view.message}</p>}
      {view.kind === "ready" && view.alerts.length === 0 && <p className="empty">No alerts yet.</p>}
      {view.kind === "ready" && view.alerts.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Fired</th>
              <th>Machine</th>
              <th>Metric</th>
              <th>Value</th>
              <th>State</th>
            </tr>
          </thead>
          <tbody>
            {view.alerts.map((alert) => {
              const state = alertState(alert);
              return (
                <tr key={alert.alert_id}>
                  <td className="muted">{formatDateTime(Date.parse(alert.fired_at))}</td>
                  <td>{alert.machine_id}</td>
                  <td>{alert.metric}</td>
                  <td className="num">{alert.value.toFixed(2)}</td>
                  <td>
                    <span className={`pill ${state}`}>{state}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
