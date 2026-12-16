/** An item waiting to be published, with the id used to acknowledge it. */
export interface OutboxItem<T> {
  id: number;
  payload: T;
}

/**
 * Queue of items that have not been confirmed as published yet.
 * An item is removed only by `ack`, after the publisher confirms it.
 */
export interface Outbox<T> {
  push(payload: T): number;
  peek(limit: number): OutboxItem<T>[];
  ack(id: number): void;
  size(): number;
}

/** In-memory outbox. The disk-backed implementation follows the same interface. */
export class MemoryOutbox<T> implements Outbox<T> {
  private readonly items: OutboxItem<T>[] = [];
  private nextId = 1;

  push(payload: T): number {
    const id = this.nextId++;
    this.items.push({ id, payload });
    return id;
  }

  peek(limit: number): OutboxItem<T>[] {
    return this.items.slice(0, Math.max(0, limit));
  }

  ack(id: number): void {
    const index = this.items.findIndex((item) => item.id === id);
    if (index !== -1) this.items.splice(index, 1);
  }

  size(): number {
    return this.items.length;
  }
}

export interface FlushResult {
  sent: number;
  pending: number;
  error?: unknown;
}

/**
 * Publishes queued items in order, acknowledging each one only after its publish succeeds.
 * On the first failure it stops, so items are never skipped and the remainder stays queued.
 */
export async function flush<T>(
  outbox: Outbox<T>,
  publish: (payload: T) => Promise<void>,
  batchSize = 100,
): Promise<FlushResult> {
  let sent = 0;

  for (;;) {
    const items = outbox.peek(batchSize);
    if (items.length === 0) break;

    for (const item of items) {
      try {
        await publish(item.payload);
      } catch (error) {
        return { sent, pending: outbox.size(), error };
      }
      outbox.ack(item.id);
      sent += 1;
    }
  }

  return { sent, pending: outbox.size() };
}
