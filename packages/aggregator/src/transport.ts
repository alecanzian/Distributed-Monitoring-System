import { flush, type Outbox } from "./outbox.js";

/** Something that can send one message on a subject. The NATS client will implement this. */
export interface Transport {
  publish(subject: string, data: string): Promise<void>;
}

/** A message ready to send, addressed by tenant and site. */
export interface Envelope {
  tenant_id: string;
  site_id: string;
  body: string;
}

/**
 * Characters that would break a subject's structure or its wildcard matching.
 * A tenant or site id containing one of them is rejected, so routing stays predictable.
 */
const FORBIDDEN = /[\s.*>]/;

/**
 * Builds the subject for a message: monitor.<tenant>.<site>.samples.
 * Tenant and site are part of the subject so subscriptions can be scoped per tenant (R5).
 */
export function subjectFor(envelope: Envelope): string {
  for (const [name, value] of [
    ["tenant_id", envelope.tenant_id],
    ["site_id", envelope.site_id],
  ] as const) {
    if (value.length === 0 || FORBIDDEN.test(value)) {
      throw new Error(`${name} cannot be used in a subject: ${JSON.stringify(value)}`);
    }
  }
  return `monitor.${envelope.tenant_id}.${envelope.site_id}.samples`;
}

/**
 * Sends everything in the outbox through the transport, in order.
 * Items are removed only after the transport confirms them (see flush).
 */
export function drain(outbox: Outbox<Envelope>, transport: Transport) {
  return flush(outbox, (envelope) => transport.publish(subjectFor(envelope), envelope.body));
}
