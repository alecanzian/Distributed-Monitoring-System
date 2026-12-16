import type { HistoryRow } from "./series.js";

export type FailureReason = "unauthenticated" | "forbidden" | "bad-request" | "server-error" | "network";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; reason: FailureReason; status?: number };

export interface HistoryParams {
  machine: string;
  from: number;
  to: number;
  metric?: string;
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
  };
}
