import { test } from "node:test";
import assert from "node:assert/strict";
import { connect } from "@nats-io/transport-node";
import { ensureConsumer, CONSUMER_NAME } from "./nats-consumer.js";

// Runs only when a broker with JetStream is reachable, for example:
//   NATS_URL=nats://localhost:4222 npm test
const url = process.env.NATS_URL;

test("creating the consumer twice is harmless", { skip: !url }, async () => {
  const nc = await connect({ servers: [url as string], name: "collector-test" });
  try {
    await ensureConsumer(nc, CONSUMER_NAME);
    await ensureConsumer(nc, CONSUMER_NAME);
  } finally {
    await nc.drain();
  }
});
