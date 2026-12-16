import { useState, type FormEvent } from "react";
import type { ApiClient, ApiResult, FailureReason } from "./client.js";
import { formatTime } from "./chart.js";
import { barPercent, sortByMetric, valueRange } from "./drilldown.js";
import type { HistoryRow } from "./series.js";

const WINDOW_MS = 6 * 60 * 60 * 1000;

const MESSAGES: Record<FailureReason, string> = {
  unauthenticated: "Your access was refused. Sign in again.",
  forbidden: "You do not have access to this machine.",
  "bad-request": "Check the machine name.",
  "server-error": "The machine could not be loaded. Try again.",
  network: "The machine could not be loaded. Check your connection and try again.",
};

type View =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; rows: HistoryRow[] };

/** Shows the latest value of each metric for one machine over the last six hours. */
export function DrillDown({ client }: { client: ApiClient }) {
  const [machine, setMachine] = useState("");
  const [view, setView] = useState<View>({ kind: "idle" });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = machine.trim();
    if (name.length === 0) return;

    const to = Date.now();
    setView({ kind: "loading" });
    const result: ApiResult<HistoryRow[]> = await client.machine({ machine: name, from: to - WINDOW_MS, to });
    setView(result.ok ? { kind: "ready", rows: sortByMetric(result.data) } : { kind: "failed", message: MESSAGES[result.reason] });
  }

  const range = view.kind === "ready" ? valueRange(view.rows) : null;

  return (
    <section className="card">
      <form onSubmit={submit} className="toolbar">
        <label>
          Machine
          <input value={machine} onChange={(event) => setMachine(event.target.value)} />
        </label>
        <button type="submit" className="primary" disabled={view.kind === "loading"}>
          Show latest values
        </button>
      </form>

      {view.kind === "loading" && <p className="muted">Loading…</p>}
      {view.kind === "failed" && <p role="alert" className="error-text">{view.message}</p>}
      {view.kind === "ready" && view.rows.length === 0 && (
        <p className="empty">No data for this machine in the last six hours.</p>
      )}
      {view.kind === "ready" && range !== null && (
        <table>
          <thead>
            <tr>
              <th>Metric</th>
              <th>Latest value</th>
              <th className="bar-head">Relative to this machine</th>
              <th>Window</th>
              <th>Quality</th>
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r) => (
              <tr key={r.metric}>
                <td>{r.metric}</td>
                <td className="num">{r.value.toFixed(2)}</td>
                <td className="bar-cell">
                  <div className="bar" style={{ width: `${barPercent(r.value, range.min, range.max)}%` }} />
                </td>
                <td className="muted">{formatTime(Date.parse(r.event_time))}</td>
                <td className="muted">{r.quality}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
