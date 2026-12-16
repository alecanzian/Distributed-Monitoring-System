import { createInterface } from "node:readline";
import { Batch, type Sample } from "@monitor/contracts";
import { NatsJetStreamTransport } from "./nats-transport.js";
import { SqliteOutbox } from "./sqlite-outbox.js";
import { drain, type Envelope } from "./transport.js";
import { queueSummaries } from "./site-runner.js";

/**
 * Site runner entry point. Reads batches of raw samples as JSON lines on stdin,
 * summarizes them, queues the result in a local SQLite outbox, and drains it to NATS.
 * Settings come from environment variables. A missing or invalid setting stops the process at startup.
 */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function positiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
}

async function readSamples(): Promise<Sample[]> {
  const samples: Sample[] = [];
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let lineNumber = 0;
  for await (const line of lines) {
    lineNumber += 1;
    if (line.trim() === "") continue;
    const parsed = Batch.safeParse(JSON.parse(line));
    if (!parsed.success) {
      throw new Error(`line ${lineNumber} is not a valid batch: ${parsed.error.issues[0]?.message ?? "invalid"}`);
    }
    samples.push(...parsed.data.samples);
  }
  return samples;
}

async function main(): Promise<void> {
  const siteId = requireEnv("SITE_ID");
  const natsUrl = requireEnv("NATS_URL");
  const outboxPath = process.env.OUTBOX_PATH ?? "outbox.db";
  const windowMs = positiveInt("WINDOW_MS", 60_000);
  const retryMs = positiveInt("RETRY_MS", 2_000);

  const samples = await readSamples();
  const outbox = new SqliteOutbox<Envelope>(outboxPath);
  const now = Date.now();
  const queued = queueSummaries(samples, { siteId, windowMs, batchIdPrefix: `${siteId}-${now}`, sentAtMs: now }, outbox);
  console.error(`site-runner: site=${siteId} samples=${samples.length} queued=${queued}`);

  const transport = await NatsJetStreamTransport.connect({ servers: [natsUrl], name: siteId });
  try {
    // Keep retrying while the link is down: anything not confirmed stays in the outbox.
    for (;;) {
      const result = await drain(outbox, transport);
      if (result.pending === 0) break;
      console.error(`site-runner: ${result.pending} pending, retrying in ${retryMs} ms`);
      await new Promise((resolve) => setTimeout(resolve, retryMs));
    }
    console.error("site-runner: all queued data confirmed");
  } finally {
    await transport.close();
    outbox.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
