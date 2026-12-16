import { PgStore } from "./pg-store.js";
import { startCollector } from "./nats-consumer.js";

/**
 * Collector service entry point. Reads its connection settings from the environment,
 * consumes the MONITOR stream, and stores each summary in TimescaleDB.
 * Shuts down cleanly on SIGINT or SIGTERM: the consumer stops, and acknowledged data is already stored.
 */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

async function main(): Promise<void> {
  const databaseUrl = requireEnv("DATABASE_URL");
  const natsUrl = requireEnv("NATS_URL");
  const name = process.env.COLLECTOR_NAME ?? "collector";

  const store = PgStore.fromUrl(databaseUrl);
  const { nc, done } = await startCollector({ servers: [natsUrl], name }, store);
  console.error(`collector: consuming from ${natsUrl}`);

  const shutdown = async (signal: string): Promise<void> => {
    console.error(`collector: ${signal} received, shutting down`);
    await nc.drain();
    await store.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await done;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
