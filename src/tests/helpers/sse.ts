import { vi } from "vitest";
import { formatSSE } from "@/lib/streaming/sse-server";

const encoder = new TextEncoder();

/** Serialises one event exactly as the server does. */
export function sse(runId: string, seq: number, type: string, data: unknown = {}): string {
  return formatSSE(runId, seq, type, data);
}

export interface MockStreamOptions {
  /** Keep the stream open after the last chunk (to test aborts). */
  keepOpen?: boolean;
  /** Error the stream after the last chunk (to test network drops). */
  errorAfter?: Error;
  status?: number;
  headers?: Record<string, string>;
}

export interface MockStream {
  response: Response;
  /** Resolves to true once the consumer cancelled the body. */
  cancelled: () => boolean;
}

/**
 * Builds a streaming `Response` that emits the given chunks one by one,
 * like a real network body. When `signal` aborts, the body errors with an
 * AbortError — the same behaviour as a real `fetch`.
 */
export function mockStream(
  chunks: Array<string | Uint8Array>,
  signal?: AbortSignal | null,
  options: MockStreamOptions = {},
): MockStream {
  let index = 0;
  let wasCancelled = false;

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      signal?.addEventListener("abort", () => {
        try {
          controller.error(new DOMException("The operation was aborted.", "AbortError"));
        } catch {
          // already closed
        }
      });
    },
    async pull(controller) {
      await Promise.resolve();
      if (index < chunks.length) {
        const chunk = chunks[index++];
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
        return;
      }
      if (options.errorAfter) {
        controller.error(options.errorAfter);
        return;
      }
      if (options.keepOpen) {
        // Never resolve: simulates a server that is still working.
        return new Promise<void>(() => undefined);
      }
      controller.close();
    },
    cancel() {
      wasCancelled = true;
    },
  });

  return {
    response: new Response(body, {
      status: options.status ?? 200,
      headers: { "Content-Type": "text/event-stream; charset=utf-8", ...options.headers },
    }),
    cancelled: () => wasCancelled,
  };
}

/** Splits a string into fixed-size pieces to simulate network fragmentation. */
export function fragment(text: string, size: number): string[] {
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  return parts;
}

export interface RecordedRequest {
  url: string;
  body: Record<string, unknown>;
  signal: AbortSignal | null | undefined;
}

/**
 * A fetch mock driven by a handler that returns chunks per request.
 * Records every request body for assertions (e.g. runIds of retries).
 */
export function createFetchMock(
  handler: (request: RecordedRequest) => MockStream | Response,
) {
  const requests: RecordedRequest[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request: RecordedRequest = {
      url: String(input),
      body: JSON.parse(String(init?.body ?? "{}")),
      signal: init?.signal,
    };
    requests.push(request);
    const result = handler(request);
    return result instanceof Response ? result : result.response;
  });
  return { fetchMock, requests };
}
