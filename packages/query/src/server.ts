import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { buildHistoryQuery } from "./history.js";

/** Runs a read query and returns its rows. The Postgres adapter implements it. */
export interface RowSource {
  rows(text: string, values: unknown[]): Promise<Record<string, unknown>[]>;
}

/**
 * Returns the tenant of an authenticated caller, or null if the caller is not authenticated.
 * The tenant comes from verified identity only, never from the request's parameters (R5).
 */
export type TenantResolver = (req: IncomingMessage) => string | null;

export interface ServerOptions {
  source: RowSource;
  resolveTenant: TenantResolver;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function route(req: IncomingMessage, res: ServerResponse, options: ServerOptions): Promise<void> {
  if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });

  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/healthz") return send(res, 200, { status: "ok" });
  if (url.pathname !== "/history") return send(res, 404, { error: "not found" });

  const tenant = options.resolveTenant(req);
  if (tenant === null || tenant.length === 0) return send(res, 401, { error: "unauthenticated" });

  let query;
  try {
    query = buildHistoryQuery({
      tenantId: tenant,
      machineId: url.searchParams.get("machine") ?? "",
      metric: url.searchParams.get("metric") ?? undefined,
      fromMs: Number(url.searchParams.get("from")),
      toMs: Number(url.searchParams.get("to")),
    });
  } catch (error) {
    if (error instanceof RangeError) return send(res, 400, { error: error.message });
    throw error;
  }

  const rows = await options.source.rows(query.text, query.values);
  return send(res, 200, { rows });
}

/** HTTP server for the query API. Errors from the database become 500 responses without internal details. */
export function createQueryServer(options: ServerOptions): Server {
  return createServer((req, res) => {
    route(req, res, options).catch(() => send(res, 500, { error: "internal error" }));
  });
}
