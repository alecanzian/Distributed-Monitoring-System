import { afterEach, describe, expect, it } from "vitest";
import { createAggregator } from "../../src/components/aggregator.js";
import { buildSamples, enrollAgent, metricName, nextValues, METRIC_COUNT, startAgent } from "../../src/components/agent.js";
import { createCollector } from "../../src/components/collector.js";
import { Registry } from "../../src/core/registry.js";
import { SampleStore } from "../../src/core/store.js";
import type { MachineState } from "../../src/core/types.js";
import { closeAll, start } from "../support/http.js";

afterEach(closeAll);

/** A central collector and a site enrolled through an aggregator, with one machine. */
async function enrolledSite() {
  const registry = new Registry();
  const collectorUrl = await start(createCollector(new SampleStore(), { registry, adminKey: "admin" }));
  const siteToken = registry.createSite("site-a").token;
  const agentToken = registry.createAgent("site-a", "machine-01", 1000).token;

  const aggregator = createAggregator({ collectorUrl });
  const aggregatorUrl = await start(aggregator.server);
  await aggregator.ensureEnrolled(siteToken);
  const agent = await enrollAgent(aggregatorUrl, agentToken);
  return { collectorUrl, aggregator, aggregatorUrl, agent };
}

describe("agent -> aggregator -> collector", () => {
  it("delivers an enrolled agent's samples to the collector snapshot", async () => {
    const { collectorUrl, aggregator, aggregatorUrl, agent } = await enrolledSite();

    const samples = buildSamples("machine-01", "site-a", Date.now(), Array(METRIC_COUNT).fill(42));
    await fetch(`${aggregatorUrl}/samples`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-credential": agent.credential },
      body: JSON.stringify({ samples }),
    });
    await aggregator.flush();

    const machines = (await (await fetch(`${collectorUrl}/snapshot`)).json()) as MachineState[];
    expect(machines).toHaveLength(1);
    expect(machines[0]).toMatchObject({ machineId: "machine-01", site: "site-a", status: "ok" });
    expect(Object.keys(machines[0].latest)).toHaveLength(METRIC_COUNT);
    expect(machines[0].latest[metricName(0)]).toBe(42);
  });

  it("returns history for a machine and metric", async () => {
    const { collectorUrl, aggregator, aggregatorUrl, agent } = await enrolledSite();
    const samples = [
      { machineId: "machine-01", site: "site-a", metric: "metric_00", value: 3, ts: Date.now() },
    ];
    await fetch(`${aggregatorUrl}/samples`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-credential": agent.credential },
      body: JSON.stringify({ samples }),
    });
    await aggregator.flush();

    const points = (await (
      await fetch(`${collectorUrl}/history?machineId=machine-01&metric=metric_00`)
    ).json()) as { value: number }[];
    expect(points.map((p) => p.value)).toEqual([3]);
  });

  it("answers 404 for unknown routes", async () => {
    const aggregatorUrl = await start(createAggregator({ collectorUrl: "http://unused" }).server);
    expect((await fetch(`${aggregatorUrl}/nope`)).status).toBe(404);
  });

  it("runs a simulated agent that sends samples on its own", async () => {
    const registry = new Registry();
    const collectorUrl = await start(createCollector(new SampleStore(), { registry, adminKey: "admin" }));
    const siteToken = registry.createSite("site-a").token;
    const agentToken = registry.createAgent("site-a", "machine-01", 1000).token;
    const aggregator = createAggregator({ collectorUrl });
    const aggregatorUrl = await start(aggregator.server);
    await aggregator.ensureEnrolled(siteToken);

    const config = await enrollAgent(aggregatorUrl, agentToken);
    const stop = startAgent({ aggregatorUrl, config });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    stop();
    await aggregator.flush();

    const machines = (await (await fetch(`${collectorUrl}/snapshot`)).json()) as MachineState[];
    expect(machines.map((m) => m.machineId)).toEqual(["machine-01"]);
  });
});

describe("agent helpers", () => {
  it("keeps simulated values within 0..100", () => {
    const values = nextValues(Array(METRIC_COUNT).fill(0), () => 0);
    expect(values.every((v) => v >= 0 && v <= 100)).toBe(true);
  });
});
