import type { IncomingMessage, ServerResponse } from "node:http";
import { heartbeat } from "./sse.js";

/**
 * Opens a server-sent event stream and keeps it alive with heartbeats until the
 * client disconnects. Callers check identity and parameters before calling this,
 * so an unauthenticated request never gets a stream.
 */
export function openStream(req: IncomingMessage, res: ServerResponse, heartbeatMs: number): void {
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  res.write(heartbeat());

  const timer = setInterval(() => res.write(heartbeat()), heartbeatMs);
  req.on("close", () => clearInterval(timer));
}
