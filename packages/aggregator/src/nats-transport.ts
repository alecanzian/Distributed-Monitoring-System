import { connect, type NatsConnection } from "@nats-io/transport-node";
import { jetstream, jetstreamManager, type JetStreamClient } from "@nats-io/jetstream";
import type { Transport } from "./transport.js";

export interface NatsTransportOptions {
  /** URLs of the site's NATS leaf node, for example nats://localhost:4222. */
  servers: string[];
  /** Name shown in NATS monitoring, to tell sites apart. */
  name?: string;
}

/** JetStream stream that stores every monitoring subject. */
export const STREAM_NAME = "MONITOR";
export const STREAM_SUBJECTS = ["monitor.>"];

/**
 * Creates the stream if it is missing. JetStream rejects a publish to a subject
 * that no stream captures, so this must run before the first publish.
 */
async function ensureStream(nc: NatsConnection): Promise<void> {
  const jsm = await jetstreamManager(nc);
  try {
    await jsm.streams.info(STREAM_NAME);
  } catch {
    await jsm.streams.add({ name: STREAM_NAME, subjects: STREAM_SUBJECTS });
  }
}

/**
 * Publishes through JetStream. A publish resolves only after the server has stored
 * the message, so the outbox removes an item only once it is safely persisted.
 * The client reconnects forever with a fixed delay, because a site link is expected to drop (C2).
 */
export class NatsJetStreamTransport implements Transport {
  private readonly encoder = new TextEncoder();

  private constructor(
    private readonly nc: NatsConnection,
    private readonly js: JetStreamClient,
  ) {}

  static async connect(options: NatsTransportOptions): Promise<NatsJetStreamTransport> {
    const nc = await connect({
      servers: options.servers,
      name: options.name,
      maxReconnectAttempts: -1,
      reconnectTimeWait: 2000,
    });
    await ensureStream(nc);
    return new NatsJetStreamTransport(nc, jetstream(nc));
  }

  async publish(subject: string, data: string): Promise<void> {
    await this.js.publish(subject, this.encoder.encode(data));
  }

  async close(): Promise<void> {
    await this.nc.drain();
  }
}
