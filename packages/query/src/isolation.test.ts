import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Pool } from "pg";
import { PgRowSource } from "./pg-source.js";
import { createQueryServer } from "./server.js";

// Runs only when a TimescaleDB with migrations 001 to 003 applied is reachable, for example:
//   DATABASE_URL=postgresql://monitor:monitor-dev@localhost:5432/monitor npm test
// The tenant is taken from a test-only header that the resolver reads. Production uses a verified token.
const url = process.env.DATABASE_URL;
const stamp = Date.now();
const TENANT_A = `iso-a-${stamp}`;
const TENANT_B = `iso-b-${stamp}`;
const WINDOW = "from=" + Date.parse("2025-12-31T23:00:00Z") + "&to=" + Date.parse("2026-01-01T01:00:00Z");

async function serverFor(pool: Pool, tenant: string): Promise<{ server: Server; base: string }> {
  const server = createQueryServer({
    source: new PgRowSource(pool),
    resolveTenant: () => tenant,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return { server, base: `http://127.0.0.1:${port}` };
}

test("each tenant reads only its own rows, on both routes (R5)", { skip: !url }, async () => {
  const pool = new Pool({ connectionString: url as string, max: 4 });
  const servers: Server[] = [];
  try {
    for (const [tenant, value] of [[TENANT_A, 1], [TENANT_B, 2]] as const) {
      await pool.query(
        `INSERT INTO summaries (tenant_id, site_id, machine_id, metric, window_start, window_ms,
                                sample_count, bad_count, min, max, mean, batch_id)
         VALUES ($1, 'site-1', 'm1', 'metric.00', '2026-01-01T00:00:00Z', 60000, 1, 0, $2, $2, $2, 'batch-1')`,
        [tenant, value],
      );
    }

    const a = await serverFor(pool, TENANT_A);
    const b = await serverFor(pool, TENANT_B);
    servers.push(a.server, b.server);

    for (const [label, path] of [
      ["history", "/history"],
      ["machine", "/machine"],
    ] as const) {
      const rowsA = (await (await fetch(`${a.base}${path}?machine=m1&${WINDOW}`)).json()) as { rows: { value: number }[] };
      const rowsB = (await (await fetch(`${b.base}${path}?machine=m1&${WINDOW}`)).json()) as { rows: { value: number }[] };
      assert.equal(rowsA.rows.length, 1, `${label}: tenant A sees one row`);
      assert.equal(rowsA.rows[0]?.value, 1, `${label}: tenant A sees its own value`);
      assert.equal(rowsB.rows.length, 1, `${label}: tenant B sees one row`);
      assert.equal(rowsB.rows[0]?.value, 2, `${label}: tenant B sees its own value`);
    }

    // A tenant named in the URL is ignored: tenant A still sees only its own row.
    const spoofed = (await (await fetch(`${a.base}/history?machine=m1&tenant=${TENANT_B}&${WINDOW}`)).json()) as {
      rows: { value: number }[];
    };
    assert.equal(spoofed.rows.length, 1);
    assert.equal(spoofed.rows[0]?.value, 1);
  } finally {
    for (const server of servers) await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.query("DELETE FROM summaries WHERE tenant_id IN ($1, $2)", [TENANT_A, TENANT_B]);
    await pool.end();
  }
});
