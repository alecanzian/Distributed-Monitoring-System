import { Pool } from "pg";
import type { Queryable } from "./store.js";

/**
 * Postgres implementation of the writer's query interface, backed by a connection pool.
 * Values are always bound as parameters by the caller, never interpolated here.
 */
export class PgStore implements Queryable {
  private constructor(private readonly pool: Pool) {}

  static fromUrl(connectionString: string, maxConnections = 10): PgStore {
    return new PgStore(new Pool({ connectionString, max: maxConnections }));
  }

  async query(text: string, values: unknown[]): Promise<unknown> {
    return this.pool.query(text, values);
  }

  /** Counts the stored summaries for one tenant. Used by tests and health checks. */
  async countSummaries(tenantId: string): Promise<number> {
    const result = await this.pool.query("SELECT count(*)::int AS n FROM summaries WHERE tenant_id = $1", [tenantId]);
    return Number(result.rows[0]?.n ?? 0);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
