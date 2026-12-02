import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { Registry, TOKEN_TTL_MS } from "../../src/core/registry.js";

describe("Registry", () => {
  let now: number;
  const clock = () => now;

  beforeEach(() => {
    now = 1_000_000;
  });

  it("enrolls a site once with its token", () => {
    const registry = new Registry(clock);
    const { token } = registry.createSite("site-a");

    const enrollment = registry.enrollSite(token);
    expect(enrollment).toMatchObject({ site: "site-a" });
    expect(registry.siteForCredential(enrollment!.credential)).toBe("site-a");
    expect(registry.enrollSite(token)).toBeNull();
  });

  it("refuses an unknown or expired token", () => {
    const registry = new Registry(clock);
    const { token } = registry.createSite("site-a");
    expect(registry.enrollSite("not-a-token")).toBeNull();

    now += TOKEN_TTL_MS + 1;
    expect(registry.enrollSite(token)).toBeNull();
  });

  it("enrolls an agent with its own token and returns its configuration", () => {
    const registry = new Registry(clock);
    registry.createSite("site-a");
    const { token, agentId } = registry.createAgent("site-a", "machine-01", 10_000);

    expect(agentId).toBe("site-a/machine-01");
    expect(registry.enrollAgent(token)).toMatchObject({
      site: "site-a",
      machineId: "machine-01",
      intervalMs: 10_000,
    });
    expect(registry.enrollAgent(token)).toBeNull();
  });

  it("rejects an invalid name, a duplicate site and a machine in an unknown site", () => {
    const registry = new Registry(clock);
    registry.createSite("site-a");
    expect(() => registry.createSite("Site A")).toThrow("invalid site name");
    expect(() => registry.createSite("site-a")).toThrow("already exists");
    expect(() => registry.createAgent("site-z", "machine-01", 10_000)).toThrow("unknown site");
  });

  it("rejects a duplicate machine and an interval below one second", () => {
    const registry = new Registry(clock);
    registry.createSite("site-a");
    registry.createAgent("site-a", "machine-01", 10_000);
    expect(() => registry.createAgent("site-a", "machine-01", 10_000)).toThrow("already exists");
    expect(() => registry.createAgent("site-a", "machine-02", 10)).toThrow("at least 1000");
  });

  it("knows which machines belong to a site", () => {
    const registry = new Registry(clock);
    registry.createSite("site-a");
    registry.createAgent("site-a", "machine-01", 10_000);
    expect(registry.hasMachine("site-a", "machine-01")).toBe(true);
    expect(registry.hasMachine("site-a", "machine-02")).toBe(false);
  });

  it("keeps enrolled sites and machines across restarts", () => {
    const path = join(mkdtempSync(join(tmpdir(), "registry-")), "registry.json");
    const first = new Registry(clock, path);
    const site = first.createSite("site-a");
    const enrolled = first.enrollSite(site.token)!;

    const second = new Registry(clock, path);
    expect(second.siteForCredential(enrolled.credential)).toBe("site-a");
  });
});

describe("agent sources", () => {
  it("defaults to simulated and keeps a node_exporter URL on the agent config", () => {
    const registry = new Registry(() => 0);
    registry.createSite("site-a");
    const simulated = registry.createAgent("site-a", "machine-01", 1000);
    const real = registry.createAgent("site-a", "machine-02", 1000, { kind: "node_exporter", url: "http://10.0.0.5:9100" });
    expect(registry.enrollAgent(simulated.token)?.source).toEqual({ kind: "simulated" });
    expect(registry.enrollAgent(real.token)?.source).toEqual({ kind: "node_exporter", url: "http://10.0.0.5:9100" });
  });

  it("refuses a malformed source", () => {
    const registry = new Registry(() => 0);
    registry.createSite("site-a");
    expect(() => registry.createAgent("site-a", "machine-01", 1000, { kind: "node_exporter", url: "ftp://x" } as never)).toThrow(
      /source must be/,
    );
    expect(() => registry.createAgent("site-a", "machine-01", 1000, { kind: "other" } as never)).toThrow(/source must be/);
  });
});
