import { join } from "node:path";
import { createCollector } from "../components/collector.js";
import { Registry } from "../core/registry.js";
import { SampleStore } from "../core/store.js";

const port = Number(process.env.PORT ?? 3001);
const dataDir = process.env.DATA_DIR ?? "./data";
const adminKey = process.env.ADMIN_KEY;

if (!adminKey) console.warn("ADMIN_KEY is not set: the admin API is disabled");

const registry = new Registry(Date.now, join(dataDir, "registry.json"));
createCollector(new SampleStore(), { registry, adminKey }).listen(port, () => {
  console.log(`collector listening on :${port}, registry in ${dataDir}`);
});
