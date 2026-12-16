import { connect, type NatsConnection } from "@nats-io/transport-node";
import { jetstream, type JetStreamClient } from "@nats-io/jetstream";
import type { Transport } from "./transport.js";

export interface NatsTransportOptions {
  /** URLs of the site's NATS leaf node, for example nats://localhost:4222. */
  servers: string[];
  /** Name shown in NATS monitoring, to tell sites apart. */
  name?: string;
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
    return new NatsJetStreamTransport(nc, jetstream(nc));
  }

  async publish(subject: string, data: string): Promise<void> {
    await this.js.publish(subject, this.encoder.encode(data));
  }

  async close(): Promise<void> {
    await this.nc.drain();
  }
}
