import http from "node:http";
import { readJsonFile, writeJsonFile } from "../core/json-file.js";
import { RefusedError } from "../core/retry.js";
import { hashSecret } from "../core/secrets.js";
import type { AgentConfig, Sample } from "../core/types.js";
import { readBody, sendJson } from "./http-util.js";

export interface AggregatorOptions {
  collectorUrl: string;
  /** Where the site credential and the known agents are kept. Holds secrets: keep it private. */
  statePath?: string;
}

export interface Aggregator {
  server: http.Server;
  isEnrolled(): boolean;
  /** Enroll the site with its token, unless it is already enrolled. */
  ensureEnrolled(token?: string): Promise<void>;
  /** Send everything received since the last flush to the collector. */
  flush(): Promise<void>;
}

interface AggregatorState {
  site?: string;
  siteCredential?: string;
  /** Hash of each agent credential -> the machine it belongs to. */
  agents: Record<string, { machineId: string }>;
}

/**
 * Site aggregator: enrolls with the central collector, enrolls the agents of its site
 * on their behalf, accepts samples only from enrolled agents and forwards them in batches.
 * No buffering yet: if the collector is unreachable, the batch is dropped and logged.
 */
export function createAggregator(options: AggregatorOptions): Aggregator {
  const { collectorUrl, statePath } = options;
  const state: AggregatorState = statePath
    ? readJsonFile<AggregatorState>(statePath, { agents: {} })
    : { agents: {} };
  let buffer: Sample[] = [];

  function save(): void {
    if (statePath) writeJsonFile(statePath, state);
  }

  async function post(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return fetch(`${collectorUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  }

  async function ensureEnrolled(token?: string): Promise<void> {
    if (state.siteCredential) return;
    if (!token) throw new Error("aggregator is not enrolled and no enrollment token was given");
    const res = await post("/enroll/site", { token });
    if (res.status === 401) throw new RefusedError("site token refused by the collector", 401);
    if (!res.ok) throw new Error(`collector answered ${res.status} to site enrollment`);
    const body = (await res.json()) as { site: string; credential: string };
    state.site = body.site;
    state.siteCredential = body.credential;
    save();
  }

  /** Forward an agent's enrollment to the collector and remember the credential it gets back. */
  async function enrollAgent(token: string): Promise<{ status: number; body: unknown }> {
    const res = await post("/enroll/agent", { token });
    const body: unknown = await res.json();
    if (res.ok) {
      const config = body as AgentConfig;
      state.agents[hashSecret(config.credential)] = { machineId: config.machineId };
      save();
    }
    return { status: res.status, body };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://aggregator");

    if (req.method === "POST" && url.pathname === "/enroll/agent") {
      const body = JSON.parse(await readBody(req)) as { token?: unknown };
      if (typeof body.token !== "string") return sendJson(res, 400, { error: "token must be a string" });
      try {
        const result = await enrollAgent(body.token);
        return sendJson(res, result.status, result.body);
      } catch {
        return sendJson(res, 502, { error: "collector unreachable" });
      }
    }

    if (req.method === "POST" && url.pathname === "/samples") {
      if (!state.siteCredential) return sendJson(res, 503, { error: "aggregator is not enrolled yet" });
      const credential = req.headers["x-agent-credential"];
      const agent = typeof credential === "string" ? state.agents[hashSecret(credential)] : undefined;
      if (!agent) return sendJson(res, 401, { error: "agent credential required" });
      const body = JSON.parse(await readBody(req)) as { samples?: Sample[] };
      if (!Array.isArray(body.samples)) return sendJson(res, 400, { error: "samples must be an array" });
      if (body.samples.some((s) => s.machineId !== agent.machineId)) {
        return sendJson(res, 403, { error: "samples must come from the enrolled machine" });
      }
      buffer.push(...body.samples);
      return sendJson(res, 202, { accepted: body.samples.length });
    }

    sendJson(res, 404, { error: "not found" });
  });

  async function flush(): Promise<void> {
    if (buffer.length === 0 || !state.siteCredential) return;
    const samples = buffer;
    buffer = [];
    try {
      const res = await post("/batches", { samples }, { authorization: `Bearer ${state.siteCredential}` });
      if (!res.ok) throw new Error(`collector answered ${res.status}`);
    } catch (err) {
      console.error(`aggregator: dropped ${samples.length} samples:`, err);
    }
  }

  return {
    server,
    isEnrolled: () => state.siteCredential !== undefined,
    ensureEnrolled,
    flush,
  };
}
