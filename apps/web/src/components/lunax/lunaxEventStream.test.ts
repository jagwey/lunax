import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { followLunaxEventStream } from "./lunaxEventStream";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const settle = () => vi.advanceTimersByTimeAsync(0);

function streamResponse() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start: (value) => {
      controller = value;
    },
  });
  const encoder = new TextEncoder();
  return {
    response: new Response(body, { headers: { "content-type": "text/event-stream" } }),
    send: (text: string) => controller.enqueue(encoder.encode(text)),
    end: () => controller.close(),
  };
}

it("delivers events split across chunks and skips comments and malformed frames", async () => {
  const stream = streamResponse();
  const events: unknown[] = [];
  const open = vi.fn(async (_init: RequestInit) => stream.response);
  const stop = followLunaxEventStream({ open, onEvent: (event) => events.push(event) });

  await settle();
  stream.send(': ping\n\ndata: {"kind":"open_');
  await settle();
  stream.send('palm"}\n\ndata: not json\n\nevent: status\r\ndata: {"n":2}\r\n\r\n');
  await settle();

  expect(new Headers(open.mock.calls[0]?.[0].headers).get("accept")).toBe("text/event-stream");
  expect(events).toEqual([{ kind: "open_palm" }, { n: 2 }]);
  stop();
});

it("reconnects after a dropped stream, waits longer after each failure, and stops for good", async () => {
  const first = streamResponse();
  const last = streamResponse();
  const events: unknown[] = [];
  const open = vi
    .fn<(init: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(first.response)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(last.response);
  const stop = followLunaxEventStream({ open, onEvent: (event) => events.push(event) });

  await settle();
  first.end();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(open).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(open).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(open).toHaveBeenCalledTimes(3);

  last.send('data: {"back":true}\n\n');
  await settle();
  expect(events).toEqual([{ back: true }]);

  stop();
  expect(open.mock.calls[2]?.[0].signal?.aborted).toBe(true);
  last.end();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(open).toHaveBeenCalledTimes(3);
});
