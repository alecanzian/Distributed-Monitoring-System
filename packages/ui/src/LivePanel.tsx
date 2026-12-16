import { useEffect, useState, type FormEvent } from "react";
import type { ApiClient, FailureReason } from "./client.js";
import { formatTime } from "./chart.js";
import { applyLiveEvent, sortedLive, type LiveValues } from "./live-view.js";

type Session = { machine: string };

type Status =
  | { kind: "idle" }
  | { kind: "connecting" }
  | { kind: "live" }
  | { kind: "ended" }
  | { kind: "failed"; reason: FailureReason };

const FAILURE_MESSAGES: Record<FailureReason, string> = {
  unauthenticated: "Your access was refused. Sign in again.",
  forbidden: "You do not have access to this machine.",
  "bad-request": "Check the machine name.",
  "server-error": "The live view could not start. Try again.",
  network: "The connection was lost. Start the live view again to resume.",
};

function statusText(status: Status): string {
  switch (status.kind) {
    case "idle":
      return "";
    case "connecting":
      return "Connecting…";
    case "live":
      return "Live";
    case "ended":
      return "The live view ended. Start it again to resume.";
    case "failed":
      return FAILURE_MESSAGES[status.reason];
  }
}

/** Shows new summaries for one machine as they arrive over the live stream. */
export function LivePanel({ client }: { client: ApiClient }) {
  const [machine, setMachine] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [values, setValues] = useState<LiveValues>({});
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  useEffect(() => {
    if (session === null) return undefined;
    setValues({});
    setStatus({ kind: "connecting" });
    return client.stream(
      { machine: session.machine },
      {
        onOpen: () => setStatus({ kind: "live" }),
        onEvent: (name, data) => {
          if (name !== "summary") return;
          setValues((previous) => applyLiveEvent(previous, data));
          setStatus({ kind: "live" });
        },
        onClosed: (reason) => {
          setStatus(reason === "closed" ? { kind: "ended" } : { kind: "failed", reason });
        },
      },
    );
  }, [client, session]);

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = machine.trim();
    if (name.length === 0) return;
    setSession({ machine: name });
  }

  const rows = sortedLive(values);

  return (
    <section>
      <form onSubmit={start}>
        <label>
          Machine{" "}
          <input value={machine} onChange={(event) => setMachine(event.target.value)} autoComplete="off" />
        </label>{" "}
        <button type="submit">Start live view</button>{" "}
        {session !== null && (
          <button type="button" onClick={() => setSession(null)}>
            Stop
          </button>
        )}
      </form>

      {session !== null && <p role="status">{statusText(status)}</p>}

      {rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Metric</th>
              <th>Latest mean</th>
              <th>Window</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.metric}>
                <td>{row.metric}</td>
                <td>{row.mean === null ? "no good samples" : row.mean.toFixed(2)}</td>
                <td>{formatTime(Date.parse(row.windowStart))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
