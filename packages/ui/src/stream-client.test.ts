import { test } from "node:test";
import assert from "node:assert/strict";
import { createApiClient, parseEvents, type StreamHandlers } from "./client.js";

function bodyOf(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
}

/** Records what the stream reports, and lets a test wait for the stream to end. */
function recorder() {
  const events: { name: string; data: unknown }[] = [];
  const closed: string[] = [];
  let wake: () => void = () => undefined;
  const handlers: StreamHandlers = {
    onEvent: (name, data) => events.push({ name, data }),
    onClosed: (reason) => {
      closed.push(reason);
      wake();
    },
  };
  const ended = () =>
    new Promise<void>((resolve) => {
      if (closed.length > 0) resolve();
      else wake = resolve;
    });
  return { handlers, events, closed, ended };
}

test("parses events, skips comments, and keeps an unfinished event for the next chunk", () => {
  const { events, rest } = parseEvents(
    'event: summary\ndata: {"metric":"cpu"}\n\n: keep-alive\n\nevent: summary\ndata: {"metric":"mem"',
  );
  assert.deepEqual(events, [{ name: "summary", data: { metric: "cpu" } }]);
  assert.equal(rest, 'event: summary\ndata: {"metric":"mem"');
});

test("drops an event whose data is not JSON", () => {
  assert.deepEqual(parseEvents("event: summary\ndata: {oops\n\n").events, []);
});

test("sends the token and machine, and delivers events, then reports a clean close", async () => {
  const calls: { url: string; authorization: string | undefined }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      authorization: new Headers(init?.headers).get("authorization") ?? undefined,
    });
    return new Response(bodyOf('event: summary\ndata: {"metric":"cpu"}\n\n: keep-alive\n\n'), { status: 200 });
  }) as typeof fetch;

  const { handlers, events, closed, ended } = recorder();
  createApiClient({ baseUrl: "/api", getToken: () => "tok-1", fetchImpl }).stream(
    { machine: "site-1-m001" },
    handlers,
  );
  await ended();

  assert.equal(calls[0]?.url, "/api/stream?machine=site-1-m001");
  assert.equal(calls[0]?.authorization, "Bearer tok-1");
  assert.deepEqual(events, [{ name: "summary", data: { metric: "cpu" } }]);
  assert.deepEqual(closed, ["closed"]);
});

test("with no token nothing is requested, and the stream reports unauthenticated", async () => {
  let requested = false;
  const fetchImpl = (async () => {
    requested = true;
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  const { handlers, closed, ended } = recorder();
  createApiClient({ baseUrl: "/api", getToken: () => null, fetchImpl }).stream({ machine: "m1" }, handlers);
  await ended();

  assert.equal(requested, false);
  assert.deepEqual(closed, ["unauthenticated"]);
});

test("a 401 reports unauthenticated and a 403 reports forbidden", async () => {
  for (const [status, reason] of [
    [401, "unauthenticated"],
    [403, "forbidden"],
  ] as const) {
    const fetchImpl = (async () => new Response(null, { status })) as typeof fetch;
    const { handlers, closed, ended } = recorder();
    createApiClient({ baseUrl: "/api", getToken: () => "tok", fetchImpl }).stream({ machine: "m1" }, handlers);
    await ended();
    assert.deepEqual(closed, [reason]);
  }
});

test("a failed connection reports a network failure", async () => {
  const fetchImpl = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  const { handlers, closed, ended } = recorder();
  createApiClient({ baseUrl: "/api", getToken: () => "tok", fetchImpl }).stream({ machine: "m1" }, handlers);
  await ended();
  assert.deepEqual(closed, ["network"]);
});

test("stopping the stream aborts it and reports nothing afterwards", async () => {
  let signal: AbortSignal | null | undefined;
  const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
    signal = init?.signal;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
      },
    });
    return new Response(body, { status: 200 });
  }) as typeof fetch;

  const { handlers, closed } = recorder();
  const stop = createApiClient({ baseUrl: "/api", getToken: () => "tok", fetchImpl }).stream(
    { machine: "m1" },
    handlers,
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  stop();
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(signal?.aborted, true);
  assert.deepEqual(closed, []);
});

test("reports open once the server accepts the stream, before any event", async () => {
  const fetchImpl = (async () => new Response(bodyOf(": keep-alive\n\n"), { status: 200 })) as typeof fetch;

  const opened: string[] = [];
  const { handlers, closed, ended } = recorder();
  createApiClient({ baseUrl: "/api", getToken: () => "tok-1", fetchImpl }).stream(
    { machine: "m1" },
    { ...handlers, onOpen: () => opened.push("open") },
  );
  await ended();

  assert.deepEqual(opened, ["open"]);
  assert.deepEqual(closed, ["closed"]);
});

test("does not report open when the server refuses the stream", async () => {
  const fetchImpl = (async () => new Response(null, { status: 401 })) as typeof fetch;

  const opened: string[] = [];
  const { handlers, closed, ended } = recorder();
  createApiClient({ baseUrl: "/api", getToken: () => "tok-1", fetchImpl }).stream(
    { machine: "m1" },
    { ...handlers, onOpen: () => opened.push("open") },
  );
  await ended();

  assert.deepEqual(opened, []);
  assert.deepEqual(closed, ["unauthenticated"]);
});
