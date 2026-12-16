import { useState, type FormEvent } from "react";
import type { ApiClient, ApiResult, FailureReason } from "./client.js";
import { scalePoints } from "./chart.js";
import { toSeries, type MetricSeries } from "./series.js";

const WINDOWS = {
  "1 hour": 60 * 60 * 1000,
  "6 hours": 6 * 60 * 60 * 1000,
} as const;
type WindowLabel = keyof typeof WINDOWS;

const WIDTH = 640;
const HEIGHT = 240;
const COLORS = ["#2563eb", "#dc2626", "#16a34a", "#9333ea", "#ea580c", "#0891b2"];

type View =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; series: MetricSeries[] };

const MESSAGES: Record<FailureReason, string> = {
  unauthenticated: "Your access was refused. Sign in again.",
  forbidden: "You do not have access to this machine.",
  "bad-request": "Check the machine name and the time window.",
  "server-error": "The history could not be loaded. Try again.",
  network: "The history could not be loaded. Check your connection and try again.",
};

/** Asks for one machine's history over a window and draws one line per metric. */
export function HistoryChart({ client }: { client: ApiClient }) {
  const [machine, setMachine] = useState("");
  const [windowLabel, setWindowLabel] = useState<WindowLabel>("1 hour");
  const [view, setView] = useState<View>({ kind: "idle" });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = machine.trim();
    if (name.length === 0) return;

    const to = Date.now();
    setView({ kind: "loading" });
    const result: ApiResult<Parameters<typeof toSeries>[0]> = await client.history({
      machine: name,
      from: to - WINDOWS[windowLabel],
      to,
    });

    if (!result.ok) {
      setView({ kind: "failed", message: MESSAGES[result.reason] });
      return;
    }
    try {
      setView({ kind: "ready", series: toSeries(result.data) });
    } catch {
      setView({ kind: "failed", message: "The history returned data that could not be read." });
    }
  }

  return (
    <section>
      <form onSubmit={submit}>
        <label>
          Machine
          <input value={machine} onChange={(event) => setMachine(event.target.value)} />
        </label>
        <label>
          Window
          <select value={windowLabel} onChange={(event) => setWindowLabel(event.target.value as WindowLabel)}>
            {(Object.keys(WINDOWS) as WindowLabel[]).map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={view.kind === "loading"}>
          Show history
        </button>
      </form>

      {view.kind === "loading" && <p>Loading…</p>}
      {view.kind === "failed" && <p role="alert">{view.message}</p>}
      {view.kind === "ready" && view.series.length === 0 && <p>No samples in this window.</p>}
      {view.kind === "ready" && view.series.length > 0 && (
        <>
          <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Metric history">
            {view.series.map((s, i) => (
              <polyline
                key={s.metric}
                points={scalePoints(s.points, WIDTH, HEIGHT)}
                fill="none"
                stroke={COLORS[i % COLORS.length]}
                strokeWidth={2}
              />
            ))}
          </svg>
          <ul>
            {view.series.map((s, i) => (
              <li key={s.metric} style={{ color: COLORS[i % COLORS.length] }}>
                {s.metric}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
