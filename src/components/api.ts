import http from "node:http";
import { readFile } from "node:fs/promises";
import { readBody, sendJson } from "./http-util.js";

/** The only admin calls the UI may make: create a site, and create one of its machines. */
const ADMIN_ROUTE = /^\/api\/admin\/sites(?:\/[^/]+\/agents)?$/;

/**
 * API server: serves the web UI, relays read requests and live events from the collector,
 * and relays the two admin calls the UI needs (the admin key is passed through, not stored).
 */
export function createApi(collectorUrl: string, indexHtmlPath: string): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://api");

    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      const html = await readFile(indexHtmlPath, "utf8");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(html);
    }

    if (req.method === "GET" && url.pathname === "/api/snapshot") {
      const upstream = await fetch(`${collectorUrl}/snapshot`);
      return sendJson(res, upstream.status, await upstream.json());
    }

    if (req.method === "GET" && url.pathname === "/api/history") {
      const upstream = await fetch(`${collectorUrl}/history${url.search}`);
      return sendJson(res, upstream.status, await upstream.json());
    }

    if (req.method === "GET" && url.pathname === "/api/events") {
      http.get(`${collectorUrl}/events`, (upstream) => {
        res.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
        });
        upstream.pipe(res);
        req.on("close", () => upstream.destroy());
      });
      return;
    }

    if (req.method === "POST" && ADMIN_ROUTE.test(url.pathname)) {
      const body = await readBody(req);
      try {
        const upstream = await fetch(`${collectorUrl}${url.pathname.replace(/^\/api/, "")}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-admin-key": String(req.headers["x-admin-key"] ?? ""),
          },
          body,
        });
        return sendJson(res, upstream.status, await upstream.json());
      } catch {
        return sendJson(res, 502, { error: "collector unreachable" });
      }
    }

    sendJson(res, 404, { error: "not found" });
  });
}
