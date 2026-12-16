import { test } from "node:test";
import assert from "node:assert/strict";
import { PgRowSource, pgRowSourceFromUrl, type PgLike } from "./pg-source.js";

test("passes the SQL and its values through unchanged and returns the rows", async () => {
  const calls: Array<{ text: string; values: unknown[] }> = [];
  const fake: PgLike = {
    async query(text, values) {
      calls.push({ text, values });
      return { rows: [{ metric: "metric.00" }] };
    },
  };
  const rows = await new PgRowSource(fake).rows("SELECT 1 WHERE tenant_id = $1", ["tenant-a"]);
  assert.deepEqual(rows, [{ metric: "metric.00" }]);
  assert.deepEqual(calls, [{ text: "SELECT 1 WHERE tenant_id = $1", values: ["tenant-a"] }]);
});

test("propagates database errors so the server can answer 500", async () => {
  const failing: PgLike = {
    async query() {
      throw new Error("connection refused");
    },
  };
  await assert.rejects(new PgRowSource(failing).rows("SELECT 1", []), /connection refused/);
});

// Runs only when a TimescaleDB with migrations 001 to 004 applied is reachable, for example:
//   DATABASE_URL=postgresql://monitor:monitor-dev@localhost:5432/monitor npm test
const url = process.env.DATABASE_URL;

test("reads only the requested tenant's rows from Postgres", { skip: !url }, async () => {
  const tenantA = `query-a-${Date.now()}`;
  const tenantB = `query-b-${Date.now()}`;
  const { source, close } = pgRowSourceFromUrl(url as string);
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url as string, max: 1 });
  try {
    const eventTime = "2026-01-01T00:00:00Z";
    for (const tenant of [tenantA, tenantB]) {
      await pool.query(
        `INSERT INTO summaries (tenant_id, site_id, machine_id, metric, window_start, window_ms,
                                sample_count, bad_count, min, max, mean, batch_id)
         VALUES ($1, 'site-1', 'm1', 'metric.00', $2, 60000, 1, 0, 42, 42, 42, 'batch-1')`,
        [tenant, eventTime],
      );
    }

    const { buildHistoryQuery } = await import("./history.js");
    const query = buildHistoryQuery({
      tenantId: tenantA,
      machineId: "m1",
      fromMs: Date.parse("2025-12-31T23:00:00Z"),
      toMs: Date.parse("2026-01-01T01:00:00Z"),
    });
    const rows = await source.rows(query.text, query.values);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.metric, "metric.00");
  } finally {
    await pool.query("DELETE FROM summaries WHERE tenant_id IN ($1, $2)", [tenantA, tenantB]);
    await pool.end();
    await close();
  }
});
