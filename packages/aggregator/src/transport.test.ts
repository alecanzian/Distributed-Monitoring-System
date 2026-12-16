import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryOutbox } from "./outbox.js";
import { drain, subjectFor, type Envelope, type Transport } from "./transport.js";

const env = (overrides: Partial<Envelope> = {}): Envelope => ({
  tenant_id: "tenant-a",
  site_id: "site-1",
  body: "{}",
  ...overrides,
});

test("builds the subject from tenant and site", () => {
  assert.equal(subjectFor(env()), "monitor.tenant-a.site-1.samples");
});

test("rejects ids that would change the subject structure", () => {
  assert.throws(() => subjectFor(env({ tenant_id: "a.b" })));
  assert.throws(() => subjectFor(env({ site_id: "a*" })));
  assert.throws(() => subjectFor(env({ tenant_id: "a>b" })));
  assert.throws(() => subjectFor(env({ site_id: "a b" })));
  assert.throws(() => subjectFor(env({ tenant_id: "" })));
});

test("drain sends each envelope on its subject, in order", async () => {
  const outbox = new MemoryOutbox<Envelope>();
  outbox.push(env({ body: "1" }));
  outbox.push(env({ site_id: "site-2", body: "2" }));

  const sent: Array<[string, string]> = [];
  const transport: Transport = {
    async publish(subject, data) {
      sent.push([subject, data]);
    },
  };

  const result = await drain(outbox, transport);
  assert.deepEqual(sent, [
    ["monitor.tenant-a.site-1.samples", "1"],
    ["monitor.tenant-a.site-2.samples", "2"],
  ]);
  assert.deepEqual(result, { sent: 2, pending: 0 });
});

test("drain keeps unsent envelopes when the transport fails", async () => {
  const outbox = new MemoryOutbox<Envelope>();
  outbox.push(env({ body: "1" }));
  outbox.push(env({ body: "2" }));

  const transport: Transport = {
    async publish(_subject, data) {
      if (data === "2") throw new Error("link down");
    },
  };

  const result = await drain(outbox, transport);
  assert.equal(result.sent, 1);
  assert.equal(result.pending, 1);
  assert.equal(outbox.peek(10)[0]?.payload.body, "2");
});
