import type { HistoryRow } from "./series.js";

export type FailureReason = "unauthenticated" | "forbidden" | "bad-request" | "server-error" | "network";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; reason: FailureReason; status?: number };

export interface HistoryParams {
  machine: string;
  from: number;
  to: number;
  metric?: string;
}

/** One event read from the live stream. */
export interface StreamEvent {
  name: string;
  data: unknown;
}

export interface StreamHandlers {
  /** Called once the server has accepted the stream, before any event arrives. */
  onOpen?: () => void;
  onEvent: (name: string, data: unknown) => void;
  /** Called once when the stream ends: "closed" when the server ends it, otherwise why it failed. */
  onClosed: (reason: FailureReason | "closed") => void;
}

export interface ClientOptions {
  /** Where the query API is reachable from the browser, for example "/api". */
  baseUrl: string;
  /** The bearer token of the signed-in user, or null when nobody is signed in. */
  getToken: () => string | null;
  /** Injectable for tests. Defaults to the browser's fetch. */
  fetchImpl?: typeof fetch;
}

export interface ApiClient {
  history(params: HistoryParams): Promise<ApiResult<HistoryRow[]>>;
  machine(params: { machine: string; from: number; to: number }): Promise<ApiResult<HistoryRow[]>>;
  /** Opens the live stream for one machine. The returned function stops it. */
  stream(params: { machine: string }, handlers: StreamHandlers): () => void;
}

/**
 * Parses complete server-sent events from the start of a buffer. Returns the events found
 * and the unfinished text to keep for the next chunk. Comments and malformed events are skipped.
 */
export function parseEvents(buffer: string): { events: StreamEvent[]; rest: string } {
  const blocks = buffer.split("\n\n");
  const rest = blocks.pop() ?? "";
  const events: StreamEvent[] = [];

  for (const block of blocks) {
    let name = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.length === 0 || line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") name = value;
      else if (field === "data") dataLines.push(value);
    }
    if (dataLines.length === 0) continue;
    try {
      events.push({ name, data: JSON.parse(dataLines.join("\n")) as unknown });
    } catch {
      // A malformed event is dropped rather than shown with a wrong value.
    }
  }
  return { events, rest };
}

/**
 * The only place the UI calls the query API. Every request carries the bearer token,
 * so no call can skip authentication. 401 and 403 are reported as different reasons,
 * so the screen can ask for a sign-in or explain a missing permission.
 */
export function createApiClient(options: ClientOptions): ApiClient {
  const doFetch = options.fetchImpl ?? fetch;

  async function get(path: string, query: Record<string, string>): Promise<ApiResult<HistoryRow[]>> {
    const token = options.getToken();
    if (token === null) return { ok: false, reason: "unauthenticated" };

    const url = `${options.baseUrl}${path}?${new URLSearchParams(query).toString()}`;
    let response: Response;
    try {
      response = await doFetch(url, { headers: { authorization: `Bearer ${token}` } });
    } catch {
      return { ok: false, reason: "network" };
    }

    if (response.status === 401) return { ok: false, reason: "unauthenticated", status: 401 };
    if (response.status === 403) return { ok: false, reason: "forbidden", status: 403 };
    if (response.status === 400) return { ok: false, reason: "bad-request", status: 400 };
    if (!response.ok) return { ok: false, reason: "server-error", status: response.status };

    const body = (await response.json()) as { rows: HistoryRow[] };
    return { ok: true, data: body.rows };
  }

  function reasonFor(status: number): FailureReason {
    if (status === 401) return "unauthenticated";
    if (status === 403) return "forbidden";
    if (status === 400) return "bad-request";
    return "server-error";
  }

  async function readStream(url: string, token: string, signal: AbortSignal, handlers: StreamHandlers): Promise<void> {
    let response: Response;
    try {
      response = await doFetch(url, { headers: { authorization: `Bearer ${token}` }, signal });
    } catch {
      if (!signal.aborted) handlers.onClosed("network");
      return;
    }

    if (!response.ok || response.body === null) {
      handlers.onClosed(reasonFor(response.status));
      return;
    }

    handlers.onOpen?.();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const parsed = parseEvents(buffer);
        buffer = parsed.rest;
        for (const event of parsed.events) handlers.onEvent(event.name, event.data);
      }
      if (!signal.aborted) handlers.onClosed("closed");
    } catch {
      if (!signal.aborted) handlers.onClosed("network");
    }
  }

  return {
    history(params) {
      const query: Record<string, string> = {
        machine: params.machine,
        from: String(params.from),
        to: String(params.to),
      };
      if (params.metric !== undefined) query.metric = params.metric;
      return get("/history", query);
    },
    machine(params) {
      return get("/machine", { machine: params.machine, from: String(params.from), to: String(params.to) });
    },
    stream(params, handlers) {
      const token = options.getToken();
      if (token === null) {
        handlers.onClosed("unauthenticated");
        return () => undefined;
      }
      const controller = new AbortController();
      const url = `${options.baseUrl}/stream?${new URLSearchParams({ machine: params.machine }).toString()}`;
      void readStream(url, token, controller.signal, handlers);
      return () => controller.abort();
    },
  };
}
