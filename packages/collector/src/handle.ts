import type { SummaryBatch } from "@monitor/contracts";
import { ingestSummaries } from "./ingest.js";
import { storeSummaries, type Queryable } from "./store.js";

/** The parts of a JetStream message the handler uses. The NATS client's message type satisfies this. */
export interface IncomingMessage {
  subject: string;
  data: Uint8Array;
  ack(): void;
  nak(): void;
  term(reason?: string): void;
}

export type HandleOutcome = "stored" | "rejected" | "retry";

/**
 * Handles one message from the stream and settles it with JetStream.
 * - Invalid messages are terminated: sending them again would not make them valid.
 * - Valid messages are acknowledged only after their rows are stored.
 * - If storing fails, the message is negatively acknowledged, so JetStream redelivers it. Nothing is lost.
 * - The optional afterStore step runs once the batch is stored. If it fails, the message is redelivered
 *   like a storage failure: the summaries are skipped as stored, and the alerts by their unique key.
 */
export async function handleMessage(
  msg: IncomingMessage,
  db: Queryable,
  afterStore?: (batch: SummaryBatch) => Promise<unknown>,
): Promise<HandleOutcome> {
  const body = new TextDecoder().decode(msg.data);
  const result = ingestSummaries(msg.subject, body);

  if (!result.ok) {
    msg.term(result.reason);
    return "rejected";
  }

  try {
    await storeSummaries(db, result.batch);
    if (afterStore !== undefined) await afterStore(result.batch);
  } catch {
    msg.nak();
    return "retry";
  }

  msg.ack();
  return "stored";
}
