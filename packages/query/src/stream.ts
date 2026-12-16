import type { IncomingMessage, ServerResponse } from "node:http";
import { buildLiveQuery } from "./live.js";
import type { RowSource } from "./server.js";
import { formatEvent, heartbeat } from "./sse.js";

export interface StreamOptions {
  heartbeatMs: number;
  pollMs: number;
  tenantId: string;
  machineId: string;
  source: RowSource;
}

/**
 * Opens a server-sent event stream for one machine. It polls for summaries stored since the
 * last one sent, so nothing is repeated or skipped, and sends heartbeats while idle. A query
 * failure ends the stream with a generic error event, without internal details.
 */
export function openStream(req: IncomingMessage, res: ServerResponse, options: StreamOptions): void {
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  res.write(heartbeat());

  // Start from now: the dashboard's snapshot covers what was stored before the connection.
  let cursor = new Date().toISOString();
  let closed = false;
  let polling = false;

  const beat = setInterval(() => res.write(heartbeat()), options.heartbeatMs);

  const stop = (): void => {
    closed = true;
    clearInterval(beat);
    clearInterval(poll);
  };

  const poll = setInterval(async () => {
    if (closed || polling) return;
    polling = true;
    try {
      const query = buildLiveQuery({ tenantId: options.tenantId, machineId: options.machineId, after: cursor });
      const rows = await options.source.rows(query.text, query.values);
      for (const row of rows) {
        if (closed) break;
        const { cursor: next, ...payload } = row;
        res.write(formatEvent("summary", payload));
        cursor = String(next);
      }
    } catch {
      if (!closed) {
        res.write(formatEvent("error", { reason: "stream stopped" }));
        stop();
        res.end();
      }
    } finally {
      polling = false;
    }
  }, options.pollMs);

  req.on("close", stop);
}
