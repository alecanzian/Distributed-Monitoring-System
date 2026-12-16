import { DatabaseSync } from "node:sqlite";
import type { Outbox, OutboxItem } from "./outbox.js";

/**
 * Outbox stored in a local SQLite file, so queued data survives a restart.
 * `synchronous = FULL` with WAL means a push has reached disk before it returns.
 * Ids keep increasing across restarts (AUTOINCREMENT), so order is preserved.
 */
export class SqliteOutbox<T> implements Outbox<T> {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS outbox (
        id      INTEGER PRIMARY KEY AUTOINCREMENT,
        payload TEXT    NOT NULL
      );
    `);
  }

  push(payload: T): number {
    const result = this.db
      .prepare("INSERT INTO outbox (payload) VALUES (?)")
      .run(JSON.stringify(payload));
    return Number(result.lastInsertRowid);
  }

  peek(limit: number): OutboxItem<T>[] {
    const rows = this.db
      .prepare("SELECT id, payload FROM outbox ORDER BY id LIMIT ?")
      .all(Math.max(0, limit)) as { id: number; payload: string }[];
    return rows.map((row) => ({ id: Number(row.id), payload: JSON.parse(row.payload) as T }));
  }

  ack(id: number): void {
    this.db.prepare("DELETE FROM outbox WHERE id = ?").run(id);
  }

  size(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM outbox").get() as { n: number };
    return Number(row.n);
  }

  close(): void {
    this.db.close();
  }
}
