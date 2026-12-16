import { useState, type FormEvent } from "react";
import type { ApiClient, ApiResult, FailureReason } from "./client.js";
import { formatTime } from "./chart.js";
import { sortByMetric } from "./drilldown.js";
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

  return (
    <section>
      <form onSubmit={submit}>
        <label>
          Machine
          <input value={machine} onChange={(event) => setMachine(event.target.value)} />
        </label>
        <button type="submit" disabled={view.kind === "loading"}>
          Show latest values
        </button>
      </form>

      {view.kind === "loading" && <p>Loading…</p>}
      {view.kind === "failed" && <p role="alert">{view.message}</p>}
      {view.kind === "ready" && view.rows.length === 0 && <p>No data for this machine in the last six hours.</p>}
      {view.kind === "ready" && view.rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Metric</th>
              <th>Latest value</th>
              <th>Window</th>
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r) => (
              <tr key={r.metric}>
                <td>{r.metric}</td>
                <td>{r.value.toFixed(2)}</td>
                <td>{formatTime(Date.parse(r.event_time))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
