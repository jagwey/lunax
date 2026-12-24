const INITIAL_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;
const EVENT_SEPARATOR = /\r\n\r\n|\n\n|\r\r/;

function eventData(event: string): string {
  return event
    .split(/\r\n|\n|\r/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).replace(/^ /, ""))
    .join("\n");
}

/**
 * Follows a JSON event stream until the returned disposer runs. `EventSource` cannot carry the
 * desktop app's bearer token, and its cookies are refused from the packaged app's origin.
 */
export function followLunaxEventStream(input: {
  readonly open: (init: RequestInit) => Promise<Response>;
  readonly onEvent: (event: unknown) => void;
}): () => void {
  const abort = new AbortController();
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = INITIAL_RETRY_MS;

  const deliver = (event: string) => {
    const data = eventData(event);
    if (data.length === 0) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }
    input.onEvent(parsed);
  };

  const connect = async () => {
    try {
      const response = await input.open({
        headers: { accept: "text/event-stream" },
        signal: abort.signal,
      });
      if (response.ok && response.body !== null) {
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let pending = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done || abort.signal.aborted) break;
          retryMs = INITIAL_RETRY_MS;
          pending += value;
          let separator = EVENT_SEPARATOR.exec(pending);
          while (separator !== null && !abort.signal.aborted) {
            deliver(pending.slice(0, separator.index));
            pending = pending.slice(separator.index + separator[0].length);
            separator = EVENT_SEPARATOR.exec(pending);
          }
        }
      } else {
        await response.body?.cancel();
      }
    } catch {
      // A dropped connection is retried below.
    }
    if (abort.signal.aborted) return;
    retryTimer = setTimeout(() => void connect(), retryMs);
    retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
  };
  void connect();

  return () => {
    abort.abort();
    clearTimeout(retryTimer);
  };
}
