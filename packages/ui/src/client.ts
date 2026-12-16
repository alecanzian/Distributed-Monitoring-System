import type { HistoryRow } from "./series.js";

export type FailureReason = "unauthenticated" | "forbidden" | "bad-request" | "server-error" | "network";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; reason: FailureReason; status?: number };

export interface HistoryParams {
  machine: string;
  from: number;
  to: number;
  metric?: string;
}

/** One fired alert, as the alerts route returns it. */
export interface AlertRow {
  alert_id: string;
  rule_id: string;
  machine_id: string;
  metric: string;
  window_start: string;
  value: number;
  fired_at: string;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
}

/** The fields an operator sends to create an alert rule. */
export interface NewRule {
  metric: string;
  comparator: ">" | "<";
  threshold: number;
}

/** A stored alert rule, as the rule route returns it. */
export interface RuleRow {
  rule_id: string;
  metric: string;
  comparator: ">" | "<";
  threshold: number;
}

/** The acknowledgement recorded on an alert. */
export interface AcknowledgeRow {
  alert_id: string;
  acknowledged_at: string;
  acknowledged_by: string;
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
  /** The caller's tenant's alerts, newest first. */
  alerts(params?: { limit?: number }): Promise<ApiResult<AlertRow[]>>;
  /** Acknowledges one alert. Operators only; a 404 means it is gone or already acknowledged. */
  acknowledge(alertId: string): Promise<ApiResult<AcknowledgeRow>>;
  /** Stores one alert rule for the caller's tenant. Operators only. */
  createRule(rule: NewRule): Promise<ApiResult<RuleRow>>;
  /** The metric names the tenant stored in the last six hours, for choosing a rule's metric. */
  metrics(): Promise<ApiResult<string[]>>;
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

  /** One request of any kind. Returns the parsed body, or the reason it failed with the HTTP status. */
  async function call(method: string, path: string, query: Record<string, string>, body?: unknown): Promise<ApiResult<unknown>> {
    const token = options.getToken();
    if (token === null) return { ok: false, reason: "unauthenticated" };

    const search = new URLSearchParams(query).toString();
    const url = `${options.baseUrl}${path}${search.length > 0 ? `?${search}` : ""}`;
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    if (body !== undefined) headers["content-type"] = "application/json";

    let response: Response;
    try {
      response = await doFetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      return { ok: false, reason: "network" };
    }

    if (!response.ok) return { ok: false, reason: reasonFor(response.status), status: response.status };
    return { ok: true, data: (await response.json()) as unknown };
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
    async alerts(params = {}) {
      const query: Record<string, string> = {};
      if (params.limit !== undefined) query.limit = String(params.limit);
      const result = await call("GET", "/alerts", query);
      if (!result.ok) return result;
      return { ok: true, data: (result.data as { alerts: AlertRow[] }).alerts };
    },
    async acknowledge(alertId) {
      const result = await call("POST", "/alerts/acknowledge", { alert: alertId });
      if (!result.ok) return result;
      return { ok: true, data: (result.data as { alert: AcknowledgeRow }).alert };
    },
    async createRule(rule) {
      const result = await call("POST", "/alerts/rules", {}, rule);
      if (!result.ok) return result;
      return { ok: true, data: (result.data as { rule: RuleRow }).rule };
    },
    async metrics() {
      const result = await call("GET", "/metrics", {});
      if (!result.ok) return result;
      return { ok: true, data: (result.data as { metrics: string[] }).metrics };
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
