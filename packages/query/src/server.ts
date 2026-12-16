import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { buildAcknowledgeQuery } from "./alert-actions.js";
import { buildCreateRuleQuery } from "./rule-actions.js";
import { buildListAlertsQuery } from "./alert-list.js";
import { buildListMetricsQuery } from "./metric-list.js";
import { ForbiddenError, requireRole, type Identity } from "./auth.js";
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

/** Returns the verified identity of a caller, or null. Write routes need the roles and subject too. */
export type IdentityResolver = (req: IncomingMessage) => Promise<Identity | null>;

/** One line of the log for a request refused as unauthenticated or forbidden. Never holds the token. */
export interface RefusalEntry {
  level: "warn";
  msg: "request refused";
  status: 401 | 403;
  method: string;
  path: string;
  error: "unauthenticated" | "forbidden";
}

export interface ServerOptions {
  source: RowSource;
  resolveTenant: TenantResolver;
  /** Needed for write routes. Without it, the acknowledge route is not served. */
  resolveIdentity?: IdentityResolver;
  /** How often an idle stream sends a heartbeat. Defaults to 15 seconds. */
  heartbeatMs?: number;
  /** How often a stream checks for newly stored summaries. Defaults to one second. */
  pollMs?: number;
  /** Receives one entry per refused request, so the operator can see why access was denied. */
  onRefusal?: (entry: RefusalEntry) => void;
}

const DEFAULT_HEARTBEAT_MS = 15_000;
const DEFAULT_POLL_MS = 1_000;

/** Sends a refusal and reports it to the log hook, without the token or any tenant. */
function refuse(
  req: IncomingMessage,
  res: ServerResponse,
  options: ServerOptions,
  status: 401 | 403,
  error: "unauthenticated" | "forbidden",
): void {
  options.onRefusal?.({
    level: "warn",
    msg: "request refused",
    status,
    method: req.method ?? "",
    path: (req.url ?? "").split("?")[0] ?? "",
    error,
  });
  send(res, status, { error });
}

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

/** Largest request body a write route accepts. A rule is a few dozen bytes. */
const MAX_BODY_BYTES = 4096;

/**
 * Checks that the caller is an authenticated operator. Sends 404 when write routes are not
 * configured, 401 for no valid caller and 403 for a caller without the operator role, and
 * returns null in each of those cases. The role is checked before any query runs.
 */
async function requireOperator(req: IncomingMessage, res: ServerResponse, options: ServerOptions): Promise<Identity | null> {
  if (options.resolveIdentity === undefined) {
    send(res, 404, { error: "not found" });
    return null;
  }
  const identity = await options.resolveIdentity(req);
  if (identity === null || identity.tenantId.length === 0) {
    refuse(req, res, options, 401, "unauthenticated");
    return null;
  }
  try {
    requireRole(identity, "operator");
  } catch (error) {
    if (error instanceof ForbiddenError) {
      refuse(req, res, options, 403, "forbidden");
      return null;
    }
    throw error;
  }
  return identity;
}

/** Reads the whole body, or returns null when it is larger than the limit. */
async function readBody(req: IncomingMessage, limit: number): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > limit) return null;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Acknowledges one alert. Operators only. The tenant and actor come from the verified identity,
 * so a tenant in the URL is ignored.
 */
async function acknowledge(req: IncomingMessage, res: ServerResponse, url: URL, options: ServerOptions): Promise<void> {
  if (req.method !== "POST") return send(res, 405, { error: "method not allowed" });
  const identity = await requireOperator(req, res, options);
  if (identity === null) return;

  let query: BuiltQuery;
  try {
    query = buildAcknowledgeQuery({
      tenantId: identity.tenantId,
      alertId: url.searchParams.get("alert") ?? "",
      actor: identity.subject,
    });
  } catch (error) {
    if (error instanceof RangeError) return send(res, 400, { error: error.message });
    throw error;
  }

  const [alert] = await options.source.rows(query.text, query.values);
  if (alert === undefined) return send(res, 404, { error: "alert not found or already acknowledged" });
  return send(res, 200, { alert });
}

/** Stores one alert rule for the caller's tenant. Operators only. The tenant never comes from the body. */
async function createRule(req: IncomingMessage, res: ServerResponse, options: ServerOptions): Promise<void> {
  if (req.method !== "POST") return send(res, 405, { error: "method not allowed" });
  const identity = await requireOperator(req, res, options);
  if (identity === null) return;

  const body = await readBody(req, MAX_BODY_BYTES);
  if (body === null) return send(res, 413, { error: "body too large" });

  let rule: unknown;
  try {
    rule = JSON.parse(body);
  } catch {
    return send(res, 400, { error: "body must be JSON" });
  }

  let query: BuiltQuery;
  try {
    query = buildCreateRuleQuery({ tenantId: identity.tenantId, rule });
  } catch (error) {
    if (error instanceof RangeError) return send(res, 400, { error: error.message });
    throw error;
  }

  const [created] = await options.source.rows(query.text, query.values);
  if (created === undefined) return send(res, 500, { error: "internal error" });
  return send(res, 201, { rule: created });
}

/**
 * Checks that the caller is authenticated and holds at least one known role. Managers and
 * operators may read alerts, so either role is enough here. Sends 404, 401 or 403 otherwise.
 */
async function requireViewer(req: IncomingMessage, res: ServerResponse, options: ServerOptions): Promise<Identity | null> {
  if (options.resolveIdentity === undefined) {
    send(res, 404, { error: "not found" });
    return null;
  }
  const identity = await options.resolveIdentity(req);
  if (identity === null || identity.tenantId.length === 0) {
    refuse(req, res, options, 401, "unauthenticated");
    return null;
  }
  if (identity.roles.length === 0) {
    refuse(req, res, options, 403, "forbidden");
    return null;
  }
  return identity;
}

/** Lists the caller's tenant's alerts, newest first. Read only: nothing here changes an alert. */
async function listAlerts(req: IncomingMessage, res: ServerResponse, url: URL, options: ServerOptions): Promise<void> {
  if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });
  const identity = await requireViewer(req, res, options);
  if (identity === null) return;

  const raw = url.searchParams.get("limit");
  let query: BuiltQuery;
  try {
    query = buildListAlertsQuery({
      tenantId: identity.tenantId,
      ...(raw === null ? {} : { limit: Number(raw) }),
    });
  } catch (error) {
    if (error instanceof RangeError) return send(res, 400, { error: error.message });
    throw error;
  }

  const alerts = await options.source.rows(query.text, query.values);
  return send(res, 200, { alerts });
}

/** How far back the metrics offered for an alert rule are looked up. */
const METRIC_WINDOW_MS = 6 * 60 * 60 * 1000;

/** Lists the metric names the caller's tenant has stored lately, for choosing a rule's metric. Read only. */
async function listMetrics(req: IncomingMessage, res: ServerResponse, options: ServerOptions): Promise<void> {
  if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });
  const identity = await requireViewer(req, res, options);
  if (identity === null) return;

  let query: BuiltQuery;
  try {
    query = buildListMetricsQuery({ tenantId: identity.tenantId, sinceMs: Date.now() - METRIC_WINDOW_MS });
  } catch (error) {
    if (error instanceof RangeError) return send(res, 400, { error: error.message });
    throw error;
  }

  const rows = await options.source.rows(query.text, query.values);
  return send(res, 200, { metrics: rows.map((row) => String(row.metric)) });
}

async function route(req: IncomingMessage, res: ServerResponse, options: ServerOptions): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/alerts/acknowledge") return acknowledge(req, res, url, options);
  if (url.pathname === "/alerts/rules") return createRule(req, res, options);
  if (url.pathname === "/alerts") return listAlerts(req, res, url, options);
  if (url.pathname === "/metrics") return listMetrics(req, res, options);
  if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });

  if (url.pathname === "/healthz") return send(res, 200, { status: "ok" });

  if (url.pathname === "/stream") {
    const tenant = await options.resolveTenant(req);
    if (tenant === null || tenant.length === 0) return refuse(req, res, options, 401, "unauthenticated");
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
  if (tenant === null || tenant.length === 0) return refuse(req, res, options, 401, "unauthenticated");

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
