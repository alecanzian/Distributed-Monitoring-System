import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createAggregator } from "../../src/components/aggregator.js";
import { enrollAgent, scrapeNodeExporter } from "../../src/components/agent.js";
import { createCollector } from "../../src/components/collector.js";
import { Registry } from "../../src/core/registry.js";
import { SampleStore } from "../../src/core/store.js";
import type { MachineState } from "../../src/core/types.js";
import { closeAll, start } from "../support/http.js";

afterEach(closeAll);

/** A fake node_exporter answering /metrics with a fixed exposition. */
async function fakeExporter(body: string): Promise<string> {
  return start(
    http.createServer((req, res) => {
      if (req.url === "/metrics") {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end(body);
      } else {
        res.writeHead(404).end();
      }
    }),
  );
}

const HOST = `
node_load1 1
node_cpu_seconds_total{cpu="0",mode="idle"} 1
node_cpu_seconds_total{cpu="1",mode="idle"} 1
node_memory_MemTotal_bytes 1000
node_memory_MemAvailable_bytes 250
node_memory_SwapTotal_bytes 0
node_filesystem_size_bytes{mountpoint="/"} 200
node_filesystem_avail_bytes{mountpoint="/"} 150
`;

describe("real source: node_exporter -> agent -> aggregator -> collector", () => {
  it("delivers the host's percentages to the collector snapshot", async () => {
    const exporterUrl = await fakeExporter(HOST);

    const registry = new Registry();
    const collectorUrl = await start(createCollector(new SampleStore(), { registry, adminKey: "admin" }));
    const siteToken = registry.createSite("site-a").token;
    const agentToken = registry.createAgent("site-a", "lab-host", 1000, { kind: "node_exporter", url: exporterUrl }).token;

    const aggregator = createAggregator({ collectorUrl });
    const aggregatorUrl = await start(aggregator.server);
    await aggregator.ensureEnrolled(siteToken);
    const agent = await enrollAgent(aggregatorUrl, agentToken);
    expect(agent.source).toEqual({ kind: "node_exporter", url: exporterUrl });

    if (agent.source?.kind !== "node_exporter") throw new Error("expected a node_exporter source");
    const samples = await scrapeNodeExporter(agent.source.url, agent.machineId, agent.site);
    await fetch(`${aggregatorUrl}/samples`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-credential": agent.credential },
      body: JSON.stringify({ samples }),
    });
    await aggregator.flush();

    const machines = (await (await fetch(`${collectorUrl}/snapshot`)).json()) as MachineState[];
    expect(machines).toHaveLength(1);
    expect(machines[0]).toMatchObject({ machineId: "lab-host", site: "site-a", status: "ok" });
    expect(machines[0].latest).toEqual({
      cpu_load_pct: 50,
      memory_used_pct: 75,
      disk_root_used_pct: 25,
    });
  });

  it("reports an unreadable exporter as an error, not as samples", async () => {
    const dead = await start(http.createServer((_req, res) => res.writeHead(500).end()));
    await expect(scrapeNodeExporter(dead, "lab-host", "site-a")).rejects.toThrow(/node_exporter answered 500/);
  });
});
