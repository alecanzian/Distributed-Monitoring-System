import { useState, type CSSProperties, type FormEvent } from "react";
import type { ApiClient, ApiResult, FailureReason } from "./client.js";
import {
  extentOf,
  formatTime,
  nearestPoints,
  placePoint,
  plotPoints,
  timeAt,
  timeTicks,
  valueTicks,
} from "./chart.js";
import { toSeries, type HistoryRow, type MetricSeries } from "./series.js";

const WINDOWS = {
  "1 hour": 60 * 60 * 1000,
  "6 hours": 6 * 60 * 60 * 1000,
} as const;
type WindowLabel = keyof typeof WINDOWS;

const WIDTH = 640;
const HEIGHT = 240;
const LABEL_SPACE = 24;
const PLOT = { width: WIDTH, height: HEIGHT };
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

const colorOf = (index: number): string => COLORS[index % COLORS.length] ?? COLORS[0] ?? "#000";

/** Asks for one machine's history, lets you pick metrics, and draws them with labelled axes. */
export function HistoryChart({ client }: { client: ApiClient }) {
  const [machine, setMachine] = useState("");
  const [windowLabel, setWindowLabel] = useState<WindowLabel>("1 hour");
  const [view, setView] = useState<View>({ kind: "idle" });
  const [selected, setSelected] = useState<string[]>([]);
  const [hoverT, setHoverT] = useState<number | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = machine.trim();
    if (name.length === 0) return;

    const to = Date.now();
    setView({ kind: "loading" });
    const result: ApiResult<HistoryRow[]> = await client.history({
      machine: name,
      from: to - WINDOWS[windowLabel],
      to,
    });

    if (!result.ok) {
      setView({ kind: "failed", message: MESSAGES[result.reason] });
      return;
    }
    try {
      const series = toSeries(result.data);
      setView({ kind: "ready", series });
      // Start with the first metric drawn, so the chart is never empty by default.
      setSelected(series.slice(0, 1).map((s) => s.metric));
    } catch {
      setView({ kind: "failed", message: "The history returned data that could not be read." });
    }
  }

  function toggle(metric: string) {
    setSelected((current) =>
      current.includes(metric) ? current.filter((m) => m !== metric) : [...current, metric],
    );
  }

  const series = view.kind === "ready" ? view.series : [];
  const shown = series.filter((s) => selected.includes(s.metric));
  const extent = extentOf(shown);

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
      {view.kind === "ready" && series.length === 0 && <p>No samples in this window.</p>}

      {series.length > 0 && (
        <>
          <fieldset>
            <legend>Metrics</legend>
            {series.map((s, i) => (
              <label key={s.metric} className="legend-item" style={{ "--swatch": colorOf(i) } as CSSProperties}>
                <input type="checkbox" checked={selected.includes(s.metric)} onChange={() => toggle(s.metric)} />
                {s.metric}
              </label>
            ))}
          </fieldset>

          {shown.length === 0 || extent === null ? (
            <p>Select at least one metric to draw.</p>
          ) : (
            <svg
              width={WIDTH}
              height={HEIGHT + LABEL_SPACE}
              viewBox={`0 0 ${WIDTH} ${HEIGHT + LABEL_SPACE}`}
              role="img"
              aria-label="Metric history"
              onMouseMove={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                const x = ((event.clientX - box.left) / box.width) * WIDTH;
                setHoverT(timeAt(extent, x, PLOT));
              }}
              onMouseLeave={() => setHoverT(null)}
            >
              {valueTicks(extent.minV, extent.maxV, 5).map((v) => {
                const y = placePoint(extent.minT, v, extent, PLOT).y;
                return (
                  <g key={`value-${v}`}>
                    <line x1={0} x2={WIDTH} y1={y} y2={y} className="grid" />
                    <text x={4} y={Math.max(11, y - 4)} className="axis-label">
                      {v.toFixed(2)}
                    </text>
                  </g>
                );
              })}
              {timeTicks(extent).map((t, i) => {
                const x = placePoint(t, extent.minV, extent, PLOT).x;
                const anchor = i === 0 ? "start" : i === 2 ? "end" : "middle";
                return (
                  <g key={`time-${t}`}>
                    <line x1={x} x2={x} y1={0} y2={HEIGHT} className="grid" />
                    <text x={x} y={HEIGHT + 16} textAnchor={anchor} className="axis-label">
                      {formatTime(t)}
                    </text>
                  </g>
                );
              })}
              {hoverT !== null && (
                <line
                  x1={placePoint(hoverT, extent.minV, extent, PLOT).x}
                  x2={placePoint(hoverT, extent.minV, extent, PLOT).x}
                  y1={0}
                  y2={HEIGHT}
                  style={{ stroke: "var(--muted)", strokeDasharray: "4 3" }}
                />
              )}
              {series.map((s, i) =>
                selected.includes(s.metric) ? (
                  <polyline
                    key={s.metric}
                    points={plotPoints(s.points, extent, PLOT)}
                    fill="none"
                    stroke={colorOf(i)}
                    strokeWidth={2}
                  />
                ) : null,
              )}
            </svg>
          )}
          {hoverT !== null && extent !== null && shown.length > 0 && (
            <p className="readout" aria-live="off">
              {formatTime(hoverT)}:{" "}
              {nearestPoints(shown, hoverT).map((r) => (
                <span key={r.metric} className="readout-item" style={{ "--swatch": colorOf(series.findIndex((s) => s.metric === r.metric)) } as CSSProperties}>
                  {r.metric} {r.point.value.toFixed(2)}
                </span>
              ))}
            </p>
          )}
        </>
      )}
    </section>
  );
}
