import { describe, expect, it, vi } from "vitest";
import { streamSSE, type StreamOutcome } from "@/lib/streaming/sse-client";
import { generateEventSchema, type GenerateEvent } from "@/lib/validation/schemas";
import { fragment, mockStream, sse } from "./helpers/sse";

const RUN = "run_current";
const encoder = new TextEncoder();

interface RunOptions {
  chunks: Array<string | Uint8Array>;
  controller?: AbortController;
  keepOpen?: boolean;
  errorAfter?: Error;
  response?: Response;
}

async function run({ chunks, controller = new AbortController(), keepOpen, errorAfter, response }: RunOptions) {
  const events: GenerateEvent[] = [];
  let stream: ReturnType<typeof mockStream> | undefined;
  const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (response) return response;
    stream = mockStream(chunks, init?.signal, { keepOpen, errorAfter });
    return stream.response;
  });

  const outcome: StreamOutcome<GenerateEvent> = await streamSSE({
    url: "/api/generate",
    body: { runId: RUN },
    runId: RUN,
    signal: controller.signal,
    parseEvent: (payload) => generateEventSchema.parse(payload),
    onEvent: (event) => events.push(event),
    fetchImpl,
  });

  return { outcome, events, fetchImpl, cancelled: () => stream?.cancelled() ?? false };
}

const deltas = (events: GenerateEvent[]) =>
  events.map((e) => (e.type === "response.delta" ? e.payload.text : "")).join("");

describe("streamSSE", () => {
  it("delivers events in order and completes on run.completed", async () => {
    const { outcome, events } = await run({
      chunks: [
        sse(RUN, 1, "response.delta", { text: "## Executive " }),
        sse(RUN, 2, "response.delta", { text: "Summary" }),
        sse(RUN, 3, "run.completed", { finishReason: "stop" }),
      ],
    });

    expect(outcome.status).toBe("completed");
    expect(deltas(events)).toBe("## Executive Summary");
  });

  it("parses events split across many small network chunks", async () => {
    const body =
      sse(RUN, 1, "response.delta", { text: "Hello " }) +
      sse(RUN, 2, "response.delta", { text: "world" }) +
      sse(RUN, 3, "run.completed");

    const { outcome, events } = await run({ chunks: fragment(body, 5) });

    expect(outcome.status).toBe("completed");
    expect(deltas(events)).toBe("Hello world");
  });

  it("decodes multi-byte UTF-8 characters split across byte chunks", async () => {
    const text = "Café – flooding 🌊 resilience";
    const bytes = encoder.encode(sse(RUN, 1, "response.delta", { text: text }) + sse(RUN, 2, "run.completed"));
    // Split into 3-byte slices so multi-byte sequences are cut in half.
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < bytes.length; i += 3) chunks.push(bytes.slice(i, i + 3));

    const { outcome, events } = await run({ chunks });

    expect(outcome.status).toBe("completed");
    expect(deltas(events)).toBe(text);
  });

  it("stops processing after a terminal event, even within the same chunk", async () => {
    const { outcome, events, cancelled } = await run({
      chunks: [
        sse(RUN, 1, "response.delta", { text: "kept" }) +
          sse(RUN, 2, "run.completed") +
          sse(RUN, 3, "response.delta", { text: " ignored" }),
      ],
      keepOpen: true, // a misbehaving server that keeps the stream open
    });

    expect(outcome.status).toBe("completed");
    expect(deltas(events)).toBe("kept");
    expect(cancelled()).toBe(true); // the reader was released and the body cancelled
  });

  it("lets a well-behaved server close the stream after the terminal event (no cancel)", async () => {
    const { outcome, cancelled } = await run({
      chunks: [sse(RUN, 1, "response.delta", { text: "done" }), sse(RUN, 2, "run.completed")],
    });
    expect(outcome.status).toBe("completed");
    expect(cancelled()).toBe(false);
  });

  it("reports run.failed as a server error with its code, message and retryable flag", async () => {
    const { outcome, events } = await run({
      chunks: [
        sse(RUN, 1, "response.delta", { text: "partial" }),
        sse(RUN, 2, "run.failed", {
          code: "provider_auth",
          message: "Bad credentials",
          retryable: false,
        }),
      ],
    });

    expect(events).toHaveLength(1);
    expect(outcome).toMatchObject({
      status: "error",
      error: { kind: "server", code: "provider_auth", message: "Bad credentials" },
    });
    expect(outcome.status === "error" && outcome.error.retryable).toBe(false);
  });

  it("ignores events that belong to a different (old) runId", async () => {
    const { outcome, events } = await run({
      chunks: [
        sse("run_old", 1, "response.delta", { text: "STALE " }),
        sse(RUN, 1, "response.delta", { text: "fresh" }),
        sse("run_old", 2, "run.completed"),
        sse(RUN, 2, "run.completed"),
      ],
    });

    expect(outcome.status).toBe("completed");
    expect(deltas(events)).toBe("fresh");
  });

  it("ignores duplicated seq numbers", async () => {
    const { outcome, events } = await run({
      chunks: [
        sse(RUN, 1, "response.delta", { text: "a" }),
        sse(RUN, 1, "response.delta", { text: "a" }),
        sse(RUN, 2, "response.delta", { text: "b" }),
        sse(RUN, 3, "run.completed"),
      ],
    });

    expect(outcome.status).toBe("completed");
    expect(deltas(events)).toBe("ab");
  });

  it("treats a gap in seq numbers as a protocol error", async () => {
    const { outcome } = await run({
      chunks: [sse(RUN, 1, "response.delta", { text: "a" }), sse(RUN, 3, "run.completed")],
    });

    expect(outcome).toMatchObject({ status: "error", error: { kind: "protocol" } });
  });

  it("detects a connection that closes before a terminal event", async () => {
    const { outcome, events } = await run({
      chunks: [sse(RUN, 1, "response.delta", { text: "half an ans" })],
    });

    expect(deltas(events)).toBe("half an ans");
    expect(outcome).toMatchObject({ status: "error", error: { kind: "interrupted" } });
  });

  it("reports a dropped connection mid-stream as a network error", async () => {
    const { outcome } = await run({
      chunks: [sse(RUN, 1, "response.delta", { text: "x" })],
      errorAfter: new TypeError("network error"),
    });

    expect(outcome).toMatchObject({ status: "error", error: { kind: "network" } });
  });

  it("rejects payloads that are not valid JSON", async () => {
    const { outcome } = await run({ chunks: ["event: message.delta\ndata: {not json\n\n"] });
    expect(outcome).toMatchObject({ status: "error", error: { kind: "protocol" } });
  });

  it("rejects payloads that do not match the event schema", async () => {
    const { outcome } = await run({
      chunks: [sse(RUN, 1, "response.delta", { delta: "wrong field name" })],
    });
    expect(outcome).toMatchObject({ status: "error", error: { kind: "protocol" } });
  });

  it("surfaces JSON error bodies from non-2xx responses", async () => {
    const { outcome } = await run({
      chunks: [],
      response: Response.json(
        { error: { code: "provider_not_configured", message: "OPENAI_API_KEY is not set." } },
        { status: 500 },
      ),
    });

    expect(outcome).toMatchObject({
      status: "error",
      error: { kind: "http", status: 500, code: "provider_not_configured", message: "OPENAI_API_KEY is not set." },
    });
  });

  it("rejects successful responses that are not event streams", async () => {
    const { outcome } = await run({ chunks: [], response: Response.json({ ok: true }) });
    expect(outcome).toMatchObject({ status: "error", error: { kind: "protocol" } });
  });

  it("reports fetch failures as network errors", async () => {
    const outcome = await streamSSE({
      url: "/api/generate",
      body: {},
      runId: RUN,
      signal: new AbortController().signal,
      parseEvent: (p) => generateEventSchema.parse(p),
      onEvent: () => undefined,
      fetchImpl: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    expect(outcome).toMatchObject({ status: "error", error: { kind: "network" } });
  });

  describe("cancellation", () => {
    it("reports a user abort mid-stream as aborted, not as an error", async () => {
      const controller = new AbortController();
      const events: GenerateEvent[] = [];
      let stream: ReturnType<typeof mockStream> | undefined;

      const promise = streamSSE({
        url: "/api/generate",
        body: {},
        runId: RUN,
        signal: controller.signal,
        parseEvent: (p) => generateEventSchema.parse(p),
        onEvent: (event) => {
          events.push(event);
          controller.abort(); // the user presses "Stop" after the first token
        },
        fetchImpl: async (_url, init) => {
          stream = mockStream(
            [sse(RUN, 1, "response.delta", { text: "first" })],
            init?.signal,
            { keepOpen: true },
          );
          return stream.response;
        },
      });

      await expect(promise).resolves.toEqual({ status: "aborted" });
      expect(deltas(events)).toBe("first");
    });

    it("returns aborted without issuing a request when already aborted", async () => {
      const controller = new AbortController();
      controller.abort();
      const { outcome, fetchImpl } = await run({ chunks: [], controller });
      expect(outcome).toEqual({ status: "aborted" });
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("reports an abort during the fetch itself as aborted", async () => {
      const controller = new AbortController();
      const outcome = await streamSSE({
        url: "/api/generate",
        body: {},
        runId: RUN,
        signal: controller.signal,
        parseEvent: (p) => generateEventSchema.parse(p),
        onEvent: () => undefined,
        fetchImpl: async () => {
          controller.abort();
          throw new DOMException("Aborted", "AbortError");
        },
      });
      expect(outcome).toEqual({ status: "aborted" });
    });
  });
});
