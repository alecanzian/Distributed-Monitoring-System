import http from "node:http";
import type { SampleStore } from "../core/store.js";
import type { Registry } from "../core/registry.js";
import { sameSecret } from "../core/secrets.js";
import type { AgentSource, Sample } from "../core/types.js";
import { readBody, sendJson } from "./http-util.js";

export interface CollectorOptions {
  registry: Registry;
  /** Required for the admin API. If unset, the admin API refuses every request. */
  adminKey?: string;
}

function bearer(req: http.IncomingMessage): string {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
}

function isAdmin(req: http.IncomingMessage, adminKey?: string): boolean {
  const given = req.headers["x-admin-key"];
  return adminKey !== undefined && adminKey.length > 0 && typeof given === "string" && sameSecret(given, adminKey);
}

/** Parse a JSON object body; undefined if the body is not a JSON object. */
async function parseBody(req: http.IncomingMessage): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readBody(req));
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Central collector: enrolls sites and machines, receives batches from aggregators,
 * keeps history in memory, and pushes a snapshot to connected clients after each batch.
 */
export function createCollector(store: SampleStore, options: CollectorOptions): http.Server {
  const { registry, adminKey } = options;
  const clients = new Set<http.ServerResponse>();

  function broadcast(): void {
    const payload = `event: snapshot\ndata: ${JSON.stringify(store.machines())}\n\n`;
    for (const client of clients) client.write(payload);
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://collector");

    if (req.method === "POST" && url.pathname === "/admin/sites") {
      if (!isAdmin(req, adminKey)) return sendJson(res, 401, { error: "admin key required" });
      const body = await parseBody(req);
      if (typeof body?.name !== "string") return sendJson(res, 400, { error: "name must be a string" });
      try {
        const issued = registry.createSite(body.name);
        return sendJson(res, 201, { site: body.name, ...issued });
      } catch (err) {
        return sendJson(res, 400, { error: message(err) });
      }
    }

    const agentRoute = url.pathname.match(/^\/admin\/sites\/([^/]+)\/agents$/);
    if (req.method === "POST" && agentRoute) {
      if (!isAdmin(req, adminKey)) return sendJson(res, 401, { error: "admin key required" });
      const body = await parseBody(req);
      if (typeof body?.machineId !== "string" || typeof body?.intervalMs !== "number") {
        return sendJson(res, 400, { error: "machineId must be a string and intervalMs a number" });
      }
      try {
        const issued = registry.createAgent(decodeURIComponent(agentRoute[1]), body.machineId, body.intervalMs, (body.source ?? { kind: "simulated" }) as AgentSource);
        return sendJson(res, 201, issued);
      } catch (err) {
        return sendJson(res, 400, { error: message(err) });
      }
    }

    if (req.method === "POST" && url.pathname === "/enroll/site") {
      const body = await parseBody(req);
      const enrollment = typeof body?.token === "string" ? registry.enrollSite(body.token) : null;
      if (!enrollment) return sendJson(res, 401, { error: "token unknown, used or expired" });
      return sendJson(res, 200, enrollment);
    }

    if (req.method === "POST" && url.pathname === "/enroll/agent") {
      const body = await parseBody(req);
      const config = typeof body?.token === "string" ? registry.enrollAgent(body.token) : null;
      if (!config) return sendJson(res, 401, { error: "token unknown, used or expired" });
      return sendJson(res, 200, config);
    }

    if (req.method === "POST" && url.pathname === "/batches") {
      const site = registry.siteForCredential(bearer(req));
      if (!site) return sendJson(res, 401, { error: "site credential required" });
      const body = await parseBody(req);
      if (!Array.isArray(body?.samples)) return sendJson(res, 400, { error: "samples must be an array" });
      const samples = body.samples as Sample[];
      const foreign = samples.find((s) => s.site !== site || !registry.hasMachine(site, s.machineId));
      if (foreign) {
        return sendJson(res, 403, { error: `sample for ${foreign.machineId} does not belong to site ${site}` });
      }
      store.add(samples);
      broadcast();
      return sendJson(res, 202, { accepted: samples.length });
    }

    if (req.method === "GET" && url.pathname === "/snapshot") {
      return sendJson(res, 200, store.machines());
    }

    if (req.method === "GET" && url.pathname === "/history") {
      const machineId = url.searchParams.get("machineId") ?? "";
      const metric = url.searchParams.get("metric") ?? "";
      const windowMs = Number(url.searchParams.get("windowMs") ?? NaN);
      const points = store.history(machineId, metric, Number.isNaN(windowMs) ? undefined : windowMs);
      return sendJson(res, 200, points);
    }

    if (req.method === "GET" && url.pathname === "/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      res.write(`event: snapshot\ndata: ${JSON.stringify(store.machines())}\n\n`);
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }

    sendJson(res, 404, { error: "not found" });
  });
}
