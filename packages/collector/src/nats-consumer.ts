import { connect, type NatsConnection } from "@nats-io/transport-node";
import { AckPolicy, jetstream, jetstreamManager } from "@nats-io/jetstream";
import type { SummaryBatch } from "@monitor/contracts";
import { fireAlertsForBatch } from "./alert-pipeline.js";
import { handleMessage, type IncomingMessage } from "./handle.js";
import type { Queryable } from "./store.js";

/**
 * Must match the stream the aggregator creates. Both packages create it if missing,
 * so the collector can start before any site has connected.
 */
export const STREAM_NAME = "MONITOR";
export const STREAM_SUBJECTS = ["monitor.>"];
export const CONSUMER_NAME = "collector";

export interface ConsumerOptions {
  servers: string[];
  name?: string;
}

async function ensureStream(nc: NatsConnection): Promise<void> {
  const jsm = await jetstreamManager(nc);
  try {
    await jsm.streams.info(STREAM_NAME);
  } catch {
    await jsm.streams.add({ name: STREAM_NAME, subjects: STREAM_SUBJECTS });
  }
}

/** Creates the durable consumer if it is missing. Its state survives restarts, so reading resumes where it stopped. */
export async function ensureConsumer(nc: NatsConnection, name = CONSUMER_NAME): Promise<void> {
  await ensureStream(nc);
  const jsm = await jetstreamManager(nc);
  try {
    await jsm.consumers.info(STREAM_NAME, name);
  } catch {
    await jsm.consumers.add(STREAM_NAME, { durable_name: name, ack_policy: AckPolicy.Explicit });
  }
}

/** The fields of a JetStream message that the handler uses. */
interface RawMessage {
  subject: string;
  data: Uint8Array;
  ack(): void;
  nak(): void;
  term(reason?: string): void;
}

function toIncoming(m: RawMessage): IncomingMessage {
  return {
    subject: m.subject,
    data: m.data,
    ack: () => m.ack(),
    nak: () => m.nak(),
    term: (reason) => m.term(reason),
  };
}

/**
 * Reads messages from the stream and settles each one through handleMessage.
 * Runs until the connection is closed.
 */
export async function consume(
  nc: NatsConnection,
  db: Queryable,
  name = CONSUMER_NAME,
  afterStore?: (batch: SummaryBatch) => Promise<unknown>,
): Promise<void> {
  const js = jetstream(nc);
  const consumer = await js.consumers.get(STREAM_NAME, name);
  const messages = await consumer.consume();
  for await (const message of messages) {
    await handleMessage(toIncoming(message), db, afterStore);
  }
}

/**
 * Connects, makes sure the stream and consumer exist, and starts consuming.
 * `done` settles when consuming stops: it rejects if the consumer fails, so the caller can react.
 */
export async function startCollector(
  options: ConsumerOptions,
  db: Queryable,
): Promise<{ nc: NatsConnection; done: Promise<void> }> {
  const nc = await connect({
    servers: options.servers,
    name: options.name,
    maxReconnectAttempts: -1,
    reconnectTimeWait: 2000,
  });
  await ensureConsumer(nc);
  // Alerts are evaluated after each batch is stored, so every running collector fires them.
  return { nc, done: consume(nc, db, CONSUMER_NAME, (batch) => fireAlertsForBatch(db, batch)) };
}
