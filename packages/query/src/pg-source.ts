import { Pool } from "pg";
import type { RowSource } from "./server.js";

/** The part of a pg Pool this adapter uses. Tests can supply a stand-in. */
export interface PgLike {
  query(text: string, values: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

/**
 * Runs query-API reads against Postgres. The SQL and its values come from the
 * query builders, which bind every value as a parameter.
 */
export class PgRowSource implements RowSource {
  constructor(private readonly db: PgLike) {}

  async rows(text: string, values: unknown[]): Promise<Record<string, unknown>[]> {
    const result = await this.db.query(text, values);
    return result.rows;
  }
}

/** Creates a pool-backed row source from a connection URL, the way the collector does. */
export function pgRowSourceFromUrl(connectionString: string, maxConnections = 5): { source: PgRowSource; close: () => Promise<void> } {
  const pool = new Pool({ connectionString, max: maxConnections });
  return {
    source: new PgRowSource(pool),
    close: () => pool.end(),
  };
}
