/**
 * Server-side helper that turns an async "producer" into an SSE `Response`.
 *
 * Each event is written exactly as the assignment contract specifies — a
 * single UTF-8 JSON `data:` line followed by a blank line:
 *
 *   data: {"runId":"…","seq":<seq>,"type":"<type>","payload":{…}}
 *
 * The producer receives an `AbortSignal` that fires when the client
 * disconnects (or cancels), so upstream work such as an LLM call can stop.
 * Unhandled producer errors become a `run.failed` event.
 */

import type { RunFailedPayload } from "@/lib/validation/schemas";

export const SSE_HEADERS: HeadersInit = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  // Disable proxy buffering (e.g. nginx) so tokens arrive promptly.
  "X-Accel-Buffering": "no",
};

export type Emit = (type: string, payload?: unknown) => void;

export interface SSEProducerContext {
  emit: Emit;
  signal: AbortSignal;
}

export interface CreateSSEResponseOptions {
  runId: string;
  /** Usually `request.signal`: fires when the client goes away. */
  requestSignal?: AbortSignal;
  producer: (context: SSEProducerContext) => Promise<void>;
  /** Maps an unexpected error to a safe, user-facing failure. */
  onError?: (error: unknown) => RunFailedPayload;
}

const encoder = new TextEncoder();

export function formatSSE(
  runId: string,
  seq: number,
  type: string,
  payload: unknown,
): string {
  return `data: ${JSON.stringify({ runId, seq, type, payload: payload ?? {} })}\n\n`;
}

export function createSSEResponse(options: CreateSSEResponseOptions): Response {
  const { runId, requestSignal, producer, onError } = options;
  const abortController = new AbortController();
  const onRequestAbort = () => abortController.abort(requestSignal?.reason);
  requestSignal?.addEventListener("abort", onRequestAbort, { once: true });

  let seq = 0;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit: Emit = (type, payload) => {
        if (closed || abortController.signal.aborted) return;
        seq += 1;
        controller.enqueue(encoder.encode(formatSSE(runId, seq, type, payload)));
      };

      try {
        await producer({ emit, signal: abortController.signal });
      } catch (error) {
        if (!abortController.signal.aborted) {
          const failure = onError?.(error) ?? {
            code: "internal_error",
            message: "An unexpected error occurred.",
            retryable: true,
          };
          emit("run.failed", failure);
        }
      } finally {
        requestSignal?.removeEventListener("abort", onRequestAbort);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // Already closed/cancelled by the consumer.
          }
        }
      }
    },
    cancel(reason) {
      closed = true;
      abortController.abort(reason);
      requestSignal?.removeEventListener("abort", onRequestAbort);
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}

/** Resolves after `ms`, or rejects early if the signal aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  options: { retryable?: boolean; details?: unknown } = {},
): Response {
  const retryable = options.retryable ?? (status >= 500 || status === 429);
  return Response.json(
    { error: { code, message, retryable, ...(options.details ? { details: options.details } : {}) } },
    { status },
  );
}
