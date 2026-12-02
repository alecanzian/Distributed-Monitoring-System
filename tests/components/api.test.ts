import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createApi } from "../../src/components/api.js";
import { createCollector } from "../../src/components/collector.js";
import { Registry } from "../../src/core/registry.js";
import { SampleStore } from "../../src/core/store.js";
import { closeAll, start } from "../support/http.js";

afterEach(closeAll);

const indexHtml = fileURLToPath(new URL("../../web/index.html", import.meta.url));
const ADMIN = "admin-key";

async function api(collectorUrl = "") {
  if (collectorUrl) return start(createApi(collectorUrl, indexHtml));
  const registry = new Registry();
  const central = await start(createCollector(new SampleStore(), { registry, adminKey: ADMIN }));
  return start(createApi(central, indexHtml));
}

function post(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("API server", () => {
  it("serves the web UI with the add-a-site form", async () => {
    const url = await api();
    const html = await (await fetch(`${url}/`)).text();
    expect(html).toContain("site-form");
  });

  it("creates a site through the admin proxy when the key is given", async () => {
    const url = await api();
    const res = await post(`${url}/api/admin/sites`, { name: "site-a" }, { "x-admin-key": ADMIN });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ site: "site-a" });
  });

  it("creates a machine of a site through the admin proxy", async () => {
    const url = await api();
    await post(`${url}/api/admin/sites`, { name: "site-a" }, { "x-admin-key": ADMIN });
    const res = await post(
      `${url}/api/admin/sites/site-a/agents`,
      { machineId: "machine-01", intervalMs: 10_000 },
      { "x-admin-key": ADMIN },
    );
    expect(res.status).toBe(201);
  });

  it("passes on a refusal when the admin key is missing", async () => {
    const url = await api();
    expect((await post(`${url}/api/admin/sites`, { name: "site-a" })).status).toBe(401);
  });

  it("does not proxy other admin routes", async () => {
    const url = await api();
    expect((await post(`${url}/api/admin/anything`, {}, { "x-admin-key": ADMIN })).status).toBe(404);
  });

  it("answers 502 when the collector is unreachable", async () => {
    const url = await api("http://127.0.0.1:1");
    const res = await post(`${url}/api/admin/sites`, { name: "site-a" }, { "x-admin-key": ADMIN });
    expect(res.status).toBe(502);
  });
});

describe("web UI markup", () => {
  it("uses each element id once, so the scripts find the right element", async () => {
    const { readFile } = await import("node:fs/promises");
    const html = await readFile(indexHtml, "utf8");
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(duplicates).toEqual([]);
  });
});
