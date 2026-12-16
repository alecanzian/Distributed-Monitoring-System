import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { buildHistoryQuery, type BuiltQuery } from "./history.js";
import { buildSnapshotQuery } from "./snapshot.js";
import { openStream } from "./stream.js";

/** Runs a read query and returns its rows. The Postgres adapter implements it. */
export interface RowSource {
  rows(text: string, values: unknown[]): Promise<Record<string, unknown>[]>;
}

/**
 * Returns the tenant of an authenticated caller, or null if the caller is not authenticated.
 * The tenant comes from verified identity only, never from the request's parameters (R5).
 */
export type TenantResolver = (req: IncomingMessage) => string | null | Promise<string | null>;

export interface ServerOptions {
  source: RowSource;
  resolveTenant: TenantResolver;
  /** How often an idle stream sends a heartbeat. Defaults to 15 seconds. */
  heartbeatMs?: number;
  /** How often a stream checks for newly stored summaries. Defaults to one second. */
  pollMs?: number;
}

const DEFAULT_HEARTBEAT_MS = 15_000;
const DEFAULT_POLL_MS = 1_000;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

type Builder = (params: URLSearchParams, tenant: string) => BuiltQuery;

/** Both read routes take the same parameters and differ only in the SQL they build. */
const readRoutes: Record<string, Builder> = {
  "/history": (params, tenant) =>
    buildHistoryQuery({
      tenantId: tenant,
      machineId: params.get("machine") ?? "",
      metric: params.get("metric") ?? undefined,
      fromMs: Number(params.get("from")),
      toMs: Number(params.get("to")),
    }),
  "/machine": (params, tenant) =>
    buildSnapshotQuery({
      tenantId: tenant,
      machineId: params.get("machine") ?? "",
      fromMs: Number(params.get("from")),
      toMs: Number(params.get("to")),
    }),
};

async function route(req: IncomingMessage, res: ServerResponse, options: ServerOptions): Promise<void> {
  if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });

  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/healthz") return send(res, 200, { status: "ok" });

  if (url.pathname === "/stream") {
    const tenant = await options.resolveTenant(req);
    if (tenant === null || tenant.length === 0) return send(res, 401, { error: "unauthenticated" });
    const machine = url.searchParams.get("machine") ?? "";
    if (machine.length === 0) return send(res, 400, { error: "machine is required" });
    return openStream(req, res, {
      heartbeatMs: options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS,
      pollMs: options.pollMs ?? DEFAULT_POLL_MS,
      tenantId: tenant,
      machineId: machine,
      source: options.source,
    });
  }

  const build = readRoutes[url.pathname];
  if (build === undefined) return send(res, 404, { error: "not found" });

  const tenant = await options.resolveTenant(req);
  if (tenant === null || tenant.length === 0) return send(res, 401, { error: "unauthenticated" });

  let query: BuiltQuery;
  try {
    query = build(url.searchParams, tenant);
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
