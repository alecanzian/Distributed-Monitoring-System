import { test } from "node:test";
import assert from "node:assert/strict";
import { NatsJetStreamTransport } from "./nats-transport.js";

// Runs only when a broker is available, for example:
//   NATS_URL=nats://localhost:4222 npm test
// The leaf or central NATS from the Compose file works. JetStream must be enabled (-js).
const url = process.env.NATS_URL;

test("publishes a message and receives a JetStream acknowledgement", { skip: !url }, async () => {
  const transport = await NatsJetStreamTransport.connect({ servers: [url as string], name: "test" });
  try {
    await transport.publish("monitor.test-tenant.test-site.samples", '{"ok":true}');
  } finally {
    await transport.close();
  }
});
