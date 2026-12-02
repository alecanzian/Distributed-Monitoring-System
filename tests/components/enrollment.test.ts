import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createAggregator } from "../../src/components/aggregator.js";
import { buildSamples, enrollAgent, METRIC_COUNT } from "../../src/components/agent.js";
import { createCollector } from "../../src/components/collector.js";
import { Registry } from "../../src/core/registry.js";
import { SampleStore } from "../../src/core/store.js";
import { RefusedError } from "../../src/core/retry.js";
import { closeAll, start } from "../support/http.js";

afterEach(closeAll);

const ADMIN = "admin-key";

async function central() {
  const registry = new Registry();
  const store = new SampleStore();
  const collectorUrl = await start(createCollector(store, { registry, adminKey: ADMIN }));
  return { registry, store, collectorUrl };
}

function post(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("admin API", () => {
  it("refuses requests without the admin key", async () => {
    const { collectorUrl } = await central();
    expect((await post(`${collectorUrl}/admin/sites`, { name: "site-a" })).status).toBe(401);
    expect(
      (await post(`${collectorUrl}/admin/sites`, { name: "site-a" }, { "x-admin-key": "wrong" })).status,
    ).toBe(401);
  });

  it("creates a site and its machines with the admin key", async () => {
    const { collectorUrl } = await central();
    const headers = { "x-admin-key": ADMIN };
    const site = await post(`${collectorUrl}/admin/sites`, { name: "site-a" }, headers);
    expect(site.status).toBe(201);
    const machine = await post(
      `${collectorUrl}/admin/sites/site-a/agents`,
      { machineId: "machine-01", intervalMs: 10_000 },
      headers,
    );
    expect(machine.status).toBe(201);
    expect(await machine.json()).toMatchObject({ agentId: "site-a/machine-01" });
  });

  it("refuses the admin API when no admin key is configured", async () => {
    const registry = new Registry();
    const url = await start(createCollector(new SampleStore(), { registry }));
    const res = await post(`${url}/admin/sites`, { name: "site-a" }, { "x-admin-key": "" });
    expect(res.status).toBe(401);
  });

  it("returns 400 for a bad site name", async () => {
    const { collectorUrl } = await central();
    const res = await post(`${collectorUrl}/admin/sites`, { name: "Bad Name" }, { "x-admin-key": ADMIN });
    expect(res.status).toBe(400);
  });
});

describe("enrollment", () => {
  it("refuses a second use of the same site token", async () => {
    const { registry, collectorUrl } = await central();
    const { token } = registry.createSite("site-a");
    expect((await post(`${collectorUrl}/enroll/site`, { token })).status).toBe(200);
    expect((await post(`${collectorUrl}/enroll/site`, { token })).status).toBe(401);
  });

  it("refuses a token that is not a string", async () => {
    const { collectorUrl } = await central();
    expect((await post(`${collectorUrl}/enroll/agent`, { token: 7 })).status).toBe(401);
  });

  it("refuses an agent whose token the aggregator forwards twice", async () => {
    const { registry, collectorUrl } = await central();
    const siteToken = registry.createSite("site-a").token;
    const agentToken = registry.createAgent("site-a", "machine-01", 10_000).token;
    const aggregator = createAggregator({ collectorUrl });
    const aggregatorUrl = await start(aggregator.server);
    await aggregator.ensureEnrolled(siteToken);

    await enrollAgent(aggregatorUrl, agentToken);
    await expect(enrollAgent(aggregatorUrl, agentToken)).rejects.toBeInstanceOf(RefusedError);
  });

  it("reports an unreachable collector to the agent", async () => {
    const aggregator = createAggregator({ collectorUrl: "http://127.0.0.1:1" });
    const aggregatorUrl = await start(aggregator.server);
    const res = await post(`${aggregatorUrl}/enroll/agent`, { token: "anything" });
    expect(res.status).toBe(502);
  });

  it("refuses to start without a token when the aggregator is not enrolled", async () => {
    const aggregator = createAggregator({ collectorUrl: "http://127.0.0.1:1" });
    expect(aggregator.isEnrolled()).toBe(false);
    await expect(aggregator.ensureEnrolled()).rejects.toThrow("no enrollment token");
  });

  it("keeps the aggregator's enrollment across a restart", async () => {
    const { registry, collectorUrl } = await central();
    const siteToken = registry.createSite("site-a").token;
    const statePath = join(mkdtempSync(join(tmpdir(), "agg-state-")), "aggregator.json");

    const first = createAggregator({ collectorUrl, statePath });
    await first.ensureEnrolled(siteToken);
    const second = createAggregator({ collectorUrl, statePath });
    expect(second.isEnrolled()).toBe(true);
    await second.ensureEnrolled(); // already enrolled: no token needed
  });
});

describe("data is accepted only from enrolled sources", () => {
  async function enrolled() {
    const { registry, store, collectorUrl } = await central();
    const siteToken = registry.createSite("site-a").token;
    const agentToken = registry.createAgent("site-a", "machine-01", 10_000).token;
    const aggregator = createAggregator({ collectorUrl });
    const aggregatorUrl = await start(aggregator.server);
    await aggregator.ensureEnrolled(siteToken);
    const agent = await enrollAgent(aggregatorUrl, agentToken);
    return { registry, store, collectorUrl, aggregator, aggregatorUrl, agent };
  }

  it("collector refuses a batch without a site credential", async () => {
    const { collectorUrl } = await central();
    const res = await post(`${collectorUrl}/batches`, { samples: [] });
    expect(res.status).toBe(401);
  });

  it("collector refuses a batch with a wrong site credential", async () => {
    const { collectorUrl } = await central();
    const res = await post(`${collectorUrl}/batches`, { samples: [] }, { authorization: "Bearer nope" });
    expect(res.status).toBe(401);
  });

  it("collector refuses samples for a machine of another site", async () => {
    const { registry, collectorUrl } = await central();
    registry.createSite("site-b");
    registry.createAgent("site-b", "machine-09", 10_000);
    const siteToken = registry.createSite("site-a").token;
    const credential = registry.enrollSite(siteToken)!.credential;

    const samples = buildSamples("machine-09", "site-b", Date.now(), [1]);
    const res = await post(
      `${collectorUrl}/batches`,
      { samples },
      { authorization: `Bearer ${credential}` },
    );
    expect(res.status).toBe(403);
  });

  it("collector refuses a batch with malformed samples", async () => {
    const { registry, collectorUrl } = await central();
    const siteToken = registry.createSite("site-a").token;
    const credential = registry.enrollSite(siteToken)!.credential;
    const res = await post(`${collectorUrl}/batches`, { samples: "nope" }, { authorization: `Bearer ${credential}` });
    expect(res.status).toBe(400);
  });

  it("aggregator refuses samples without an agent credential", async () => {
    const { aggregatorUrl } = await enrolled();
    const res = await post(`${aggregatorUrl}/samples`, { samples: [] });
    expect(res.status).toBe(401);
  });

  it("aggregator refuses samples with a credential it did not issue", async () => {
    const { aggregatorUrl } = await enrolled();
    const res = await post(`${aggregatorUrl}/samples`, { samples: [] }, { "x-agent-credential": "forged" });
    expect(res.status).toBe(401);
  });

  it("aggregator refuses samples for a machine other than the enrolled one", async () => {
    const { aggregatorUrl, agent } = await enrolled();
    const samples = buildSamples("machine-02", "site-a", Date.now(), Array(METRIC_COUNT).fill(1));
    const res = await post(
      `${aggregatorUrl}/samples`,
      { samples },
      { "x-agent-credential": agent.credential },
    );
    expect(res.status).toBe(403);
  });

  it("aggregator refuses samples before it is enrolled", async () => {
    const collectorUrl = await start(createCollector(new SampleStore(), { registry: new Registry() }));
    const aggregatorUrl = await start(createAggregator({ collectorUrl }).server);
    const res = await post(`${aggregatorUrl}/samples`, { samples: [] }, { "x-agent-credential": "x" });
    expect(res.status).toBe(503);
  });

  it("an enrolled agent's samples are stored under its site", async () => {
    const { store, aggregator, aggregatorUrl, agent } = await enrolled();
    const samples = buildSamples("machine-01", "site-a", Date.now(), Array(METRIC_COUNT).fill(5));
    await post(`${aggregatorUrl}/samples`, { samples }, { "x-agent-credential": agent.credential });
    await aggregator.flush();
    expect(store.machines()).toMatchObject([{ machineId: "machine-01", site: "site-a" }]);
  });
});
