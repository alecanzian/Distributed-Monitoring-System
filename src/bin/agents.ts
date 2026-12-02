import { join } from "node:path";
import { enrollAgent, startAgent } from "../components/agent.js";
import { readJsonFile, writeJsonFile } from "../core/json-file.js";
import { retry } from "../core/retry.js";
import { hashSecret } from "../core/secrets.js";
import type { AgentConfig } from "../core/types.js";

const aggregatorUrl = process.env.AGGREGATOR_URL ?? "http://localhost:3002";
const tokens = (process.env.AGENT_TOKENS ?? "")
  .split(",")
  .map((t) => t.trim())
  .filter((t) => t.length > 0);
const stateDir = process.env.STATE_DIR ?? join(process.env.DATA_DIR ?? "./data", "agents");

if (tokens.length === 0) {
  console.error("AGENT_TOKENS is empty: nothing to enroll (see docs/enrollment.md)");
  process.exit(1);
}

// One simulated agent per machine, all in this process for the smallest version.
for (const token of tokens) {
  // The configuration (including the credential) is kept per token, so a restart does not re-enroll.
  const file = join(stateDir, `${hashSecret(token).slice(0, 16)}.json`);
  let config = readJsonFile<AgentConfig | undefined>(file, undefined);
  if (!config) {
    config = await retry("agent enrollment", () => enrollAgent(aggregatorUrl, token));
    writeJsonFile(file, config);
  }
  startAgent({ aggregatorUrl, config });
  console.log(`agent ${config.machineId} of ${config.site} -> ${aggregatorUrl} every ${config.intervalMs} ms`);
}
