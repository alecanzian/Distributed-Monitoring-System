/** Event names become SSE field names, so they must be plain and single-line. */
const EVENT_NAME = /^[a-z][a-z0-9-]{0,39}$/;

/**
 * Frames one server-sent event. The payload is serialised as JSON on a single
 * line, so a value containing newlines cannot break the framing.
 */
export function formatEvent(name: string, data: unknown): string {
  if (!EVENT_NAME.test(name)) {
    throw new RangeError(`invalid event name: ${JSON.stringify(name)}`);
  }
  const json = JSON.stringify(data);
  if (json === undefined) {
    throw new TypeError("event data must be JSON-serialisable");
  }
  return `event: ${name}\ndata: ${json}\n\n`;
}

/** A comment line the browser ignores, sent to keep idle connections open. */
export function heartbeat(): string {
  return ": keep-alive\n\n";
}
