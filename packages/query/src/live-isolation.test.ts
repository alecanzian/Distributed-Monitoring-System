import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Pool } from "pg";
import { PgRowSource } from "./pg-source.js";
import { createQueryServer } from "./server.js";

// Runs only when a TimescaleDB with migrations 001 to 004 applied is reachable, for example:
//   DATABASE_URL=postgresql://monitor:monitor-dev@localhost:5432/monitor npm test
// The tenant comes from a test-only resolver, as in the history isolation test. Production uses a verified token.
const url = process.env.DATABASE_URL;
const stamp = Date.now();
const TENANT_A = `live-a-${stamp}`;
const TENANT_B = `live-b-${stamp}`;
const MACHINE = "live-m1";
const METRIC_A = `a-only-${stamp}`;
const METRIC_B = `b-only-${stamp}`;

async function serverFor(pool: Pool, tenant: string): Promise<{ server: Server; base: string }> {
  const server = createQueryServer({
    source: new PgRowSource(pool),
    resolveTenant: () => tenant,
    heartbeatMs: 20,
    pollMs: 20,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return { server, base: `http://127.0.0.1:${port}` };
}

/** Reads a stream for a fixed time and returns everything it delivered. */
async function readFor(reader: ReadableStreamDefaultReader<Uint8Array>, ms: number): Promise<string> {
  const decoder = new TextDecoder();
  const deadline = Date.now() + ms;
  let text = "";
  while (Date.now() < deadline) {
    const chunk = await reader.read();
    if (chunk.done) break;
    text += decoder.decode(chunk.value, { stream: true });
  }
  return text;
}

test("a live stream never receives another tenant's summaries (R5)", { skip: !url }, async () => {
  const pool = new Pool({ connectionString: url as string, max: 4 });
  const servers: Server[] = [];
  const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
  try {
    const a = await serverFor(pool, TENANT_A);
    const b = await serverFor(pool, TENANT_B);
    servers.push(a.server, b.server);

    const streamA = await fetch(`${a.base}/stream?machine=${MACHINE}`);
    const streamB = await fetch(`${b.base}/stream?machine=${MACHINE}`);
    const readerA = streamA.body!.getReader();
    const readerB = streamB.body!.getReader();
    readers.push(readerA, readerB);

    // Let both streams set their starting point before anything is stored.
    await new Promise((resolve) => setTimeout(resolve, 100));

    for (const [tenant, metric] of [
      [TENANT_A, METRIC_A],
      [TENANT_B, METRIC_B],
    ] as const) {
      await pool.query(
        `INSERT INTO summaries (tenant_id, site_id, machine_id, metric, window_start, window_ms,
                                sample_count, bad_count, min, max, mean, batch_id)
         VALUES ($1, 'site-1', $2, $3, date_trunc('minute', now()), 60000, 60, 0, 1, 2, 1.5, 'batch-live')`,
        [tenant, MACHINE, metric],
      );
    }

    const textA = await readFor(readerA, 1500);
    const textB = await readFor(readerB, 1500);

    assert.match(textA, new RegExp(METRIC_A), "tenant A's stream receives its own summary");
    assert.doesNotMatch(textA, new RegExp(METRIC_B), "tenant A's stream never receives tenant B's summary");
    assert.match(textB, new RegExp(METRIC_B), "tenant B's stream receives its own summary");
    assert.doesNotMatch(textB, new RegExp(METRIC_A), "tenant B's stream never receives tenant A's summary");
  } finally {
    for (const reader of readers) await reader.cancel().catch(() => undefined);
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.query("DELETE FROM summaries WHERE tenant_id IN ($1, $2)", [TENANT_A, TENANT_B]);
    await pool.end();
  }
});
