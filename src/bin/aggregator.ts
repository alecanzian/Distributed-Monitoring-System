import { join } from "node:path";
import { createAggregator } from "../components/aggregator.js";
import { retry } from "../core/retry.js";

const port = Number(process.env.PORT ?? 3002);
const collectorUrl = process.env.COLLECTOR_URL ?? "http://localhost:3001";
const flushMs = Number(process.env.FLUSH_MS ?? 10_000);
const statePath = process.env.STATE_FILE ?? join(process.env.DATA_DIR ?? "./data", "aggregator.json");
const enrollToken = process.env.ENROLL_TOKEN;

const aggregator = createAggregator({ collectorUrl, statePath });

if (!aggregator.isEnrolled() && !enrollToken) {
  console.error("aggregator is not enrolled: set ENROLL_TOKEN (see docs/enrollment.md)");
  process.exit(1);
}
await retry("site enrollment", () => aggregator.ensureEnrolled(enrollToken));
console.log("aggregator enrolled with the collector");

setInterval(() => void aggregator.flush(), flushMs);
aggregator.server.listen(port, () => {
  console.log(`aggregator listening on :${port}, forwarding to ${collectorUrl} every ${flushMs} ms`);
});
