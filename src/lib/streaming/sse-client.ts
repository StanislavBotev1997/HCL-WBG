import { apiErrorBodySchema, type RunFailedPayload } from "@/lib/validation/schemas";
import { SSEParser, type SSEMessage } from "./sse-parser";

/**
 * A reusable client for POST-based Server-Sent Event streams.
 *
 * `EventSource` only supports GET without a body, so this uses
 * fetch + ReadableStream + TextDecoder + AbortController instead.
 *
 * Guarantees:
 *   - Only events whose `runId` matches the request's runId reach `onEvent`.
 *   - `seq` must increase by exactly one; duplicates/replays are ignored and
 *     gaps are reported as a protocol error.
 *   - Nothing is delivered after a terminal event (`run.completed` /
 *     `run.failed`), even if more data was in the same network chunk.
 *   - A stream that ends without a terminal event is reported as
 *     `interrupted`, never as success.
 *   - User cancellation (the caller's AbortSignal) is reported as `aborted`
 *     and is distinguishable from network failures.
 *   - The reader is always released / cancelled before the function returns.
 */

/** Minimum shape every streamed event must satisfy. */
export interface StreamEnvelope {
  runId: string;
  seq: number;
  type: string;
}

export type StreamErrorKind =
  | "network" // fetch failed or the connection dropped mid-stream
  | "http" // non-2xx response
  | "protocol" // malformed or out-of-order events
  | "interrupted" // stream closed without a terminal event
  | "server"; // the server reported run.failed

export class StreamError extends Error {
  constructor(
    readonly kind: StreamErrorKind,
    message: string,
    readonly options: { status?: number; code?: string; retryable?: boolean; cause?: unknown } = {},
  ) {
    super(message);
    this.name = "StreamError";
  }

  get status(): number | undefined {
    return this.options.status;
  }

  get code(): string | undefined {
    return this.options.code;
  }

  /**
   * Whether retrying could help. Transport problems (network, interruption,
   * malformed stream) are retryable; server/HTTP errors say so explicitly.
   */
  get retryable(): boolean {
    if (this.options.retryable !== undefined) return this.options.retryable;
    if (this.kind === "http") {
      const status = this.options.status ?? 500;
      return status >= 500 || status === 429;
    }
    return true;
  }
}

export type StreamOutcome<E> =
  | { status: "completed"; terminalEvent: E }
  | { status: "aborted" }
  | { status: "error"; error: StreamError };

export interface StreamSSEOptions<E extends StreamEnvelope> {
  url: string;
  body: unknown;
  /** The runId of this request; events for any other runId are ignored. */
  runId: string;
  /** Aborting this signal cancels the request (reported as `aborted`). */
  signal: AbortSignal;
  /**
   * Validates a decoded JSON payload and returns a typed event.
   * Must throw if the payload is not a valid event.
   */
  parseEvent: (payload: unknown) => E;
  /** Called for every accepted, non-terminal event of this run. */
  onEvent: (event: E) => void;
  /** Overridable for tests. */
  fetchImpl?: typeof fetch;
}

const TERMINAL_EVENT_TYPES = new Set(["run.completed", "run.failed"]);

export function isTerminalEvent(event: StreamEnvelope): boolean {
  return TERMINAL_EVENT_TYPES.has(event.type);
}

export async function streamSSE<E extends StreamEnvelope>(
  options: StreamSSEOptions<E>,
): Promise<StreamOutcome<E>> {
  const { url, body, runId, signal, parseEvent, onEvent } = options;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);

  if (signal.aborted) return { status: "aborted" };

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify(body),
      signal,
      cache: "no-store",
    });
  } catch (cause) {
    if (signal.aborted) return { status: "aborted" };
    return {
      status: "error",
      error: new StreamError(
        "network",
        "Could not reach the server. Check your connection and try again.",
        { cause },
      ),
    };
  }

  if (!response.ok) {
    return { status: "error", error: await errorFromResponse(response) };
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream") || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    return {
      status: "error",
      error: new StreamError(
        "protocol",
        "The server returned an unexpected response format.",
        { status: response.status },
      ),
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  const pending: SSEMessage[] = [];
  const parser = new SSEParser((message) => pending.push(message));

  let lastSeq = 0;
  let readerDone = false;
  let terminalReceived = false;

  /**
   * Processes parsed messages. Returns an outcome once a terminal event or a
   * protocol error is reached; otherwise `null` to keep reading.
   */
  const drain = (): StreamOutcome<E> | null => {
    while (pending.length > 0) {
      const message = pending.shift()!;

      let event: E;
      try {
        event = parseEvent(JSON.parse(message.data));
      } catch (cause) {
        return {
          status: "error",
          error: new StreamError(
            "protocol",
            "Received an invalid event from the server.",
            { cause },
          ),
        };
      }

      // Events from another (older) run must never reach this run's state.
      if (event.runId !== runId) continue;

      // Duplicates or replays: already handled, ignore.
      if (event.seq <= lastSeq) continue;
      if (event.seq !== lastSeq + 1) {
        return {
          status: "error",
          error: new StreamError(
            "protocol",
            `Events were lost in transit (expected #${lastSeq + 1}, received #${event.seq}).`,
          ),
        };
      }
      lastSeq = event.seq;

      if (event.type === "run.completed") {
        return { status: "completed", terminalEvent: event };
      }
      if (event.type === "run.failed") {
        const payload = (event as unknown as { payload?: Partial<RunFailedPayload> }).payload;
        return {
          status: "error",
          error: new StreamError("server", payload?.message ?? "The server reported an error.", {
            code: payload?.code,
            retryable: payload?.retryable,
          }),
        };
      }

      onEvent(event);
    }
    return null;
  };

  try {
    while (true) {
      if (signal.aborted) return { status: "aborted" };

      const { value, done } = await reader.read();
      if (done) {
        readerDone = true;
        // Flush any bytes still held by the decoder (e.g. a dangling multi-byte char).
        parser.feed(decoder.decode());
        const outcome = drain();
        parser.end();
        if (outcome) return outcome;
        if (signal.aborted) return { status: "aborted" };
        return {
          status: "error",
          error: new StreamError(
            "interrupted",
            "The connection closed before the response was complete.",
          ),
        };
      }

      parser.feed(decoder.decode(value, { stream: true }));
      const outcome = drain();
      if (outcome) {
        terminalReceived =
          outcome.status === "completed" ||
          (outcome.status === "error" && outcome.error.kind === "server");
        return outcome;
      }
    }
  } catch (cause) {
    if (signal.aborted || isAbortError(cause)) return { status: "aborted" };
    return {
      status: "error",
      error: new StreamError(
        "network",
        "The connection was interrupted while receiving the response.",
        { cause },
      ),
    };
  } finally {
    // After a terminal event nothing more is processed. A well-behaved server
    // closes the stream right away, so give it a moment to finish cleanly
    // (no "aborted" request in DevTools); otherwise cancel the read.
    if (!readerDone && terminalReceived && !signal.aborted) {
      readerDone = await waitForClose(reader, TERMINAL_CLOSE_GRACE_MS);
    }
    if (!readerDone) {
      // Stops the underlying network read; safe to call after errors.
      await reader.cancel().catch(() => undefined);
    }
    try {
      reader.releaseLock();
    } catch {
      // Already released.
    }
  }
}

const TERMINAL_CLOSE_GRACE_MS = 250;

/** Reads and discards until the stream ends; false if it is still open after `ms`. */
async function waitForClose(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  ms: number,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const untilDone = (async () => {
    try {
      while (true) {
        const { done } = await reader.read();
        if (done) return true;
      }
    } catch {
      return false;
    }
  })();
  try {
    return await Promise.race([untilDone, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function errorFromResponse(response: Response): Promise<StreamError> {
  let message = `The server responded with an error (${response.status}).`;
  let code: string | undefined;
  let retryable: boolean | undefined;
  try {
    const parsed = apiErrorBodySchema.safeParse(await response.json());
    if (parsed.success) {
      message = parsed.data.error.message;
      code = parsed.data.error.code;
      retryable = parsed.data.error.retryable;
    }
  } catch {
    // Non-JSON error body: keep the generic message.
  }
  return new StreamError("http", message, { status: response.status, code, retryable });
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name: unknown }).name === "AbortError"
  );
}
