import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SSEParser } from "@/lib/streaming/sse-parser";
import type { LLMProvider, StreamChunk, StreamTextRequest } from "@/lib/ai/provider";

// Replace only the provider factory; keep the real error classes.
const getLLMProvider = vi.fn<() => LLMProvider>();
vi.mock("@/lib/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai")>()),
  getLLMProvider: () => getLLMProvider(),
}));

const { POST: analyze } = await import("@/app/api/analyze/route");
const { POST: generate } = await import("@/app/api/generate/route");
const { ProviderConfigurationError, ProviderRequestError } = await import("@/lib/ai/provider");

interface ParsedEvent {
  runId: string;
  seq: number;
  type: string;
  payload: Record<string, unknown>;
}

async function readRaw(response: Response): Promise<string> {
  return new TextDecoder().decode(await response.arrayBuffer());
}

function parseEvents(raw: string): ParsedEvent[] {
  const events: ParsedEvent[] = [];
  const parser = new SSEParser((m) => events.push(JSON.parse(m.data)));
  parser.feed(raw);
  parser.end();
  return events;
}

const readEvents = async (response: Response) => parseEvents(await readRaw(response));

const post = (body: unknown) =>
  new Request("http://localhost/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

function fakeProvider(chunks: StreamChunk[] | (() => AsyncIterable<StreamChunk>)): LLMProvider & {
  calls: StreamTextRequest[];
} {
  const calls: StreamTextRequest[] = [];
  return {
    name: "fake",
    model: "fake-model",
    calls,
    async streamText(request) {
      calls.push(request);
      if (typeof chunks === "function") return chunks();
      return (async function* () {
        yield* chunks;
      })();
    },
  };
}

const RUN = "run_12345678";
const validGenerateBody = {
  runId: RUN,
  briefing: "Solana is a coastal region with flooding.",
  priorities: [{ id: "priority-1", text: "Improve drainage maintenance" }],
  messages: [{ role: "user", content: "Generate recommendations" }],
};

beforeEach(() => {
  vi.stubEnv("ANALYZE_STEP_DELAY_MS", "0");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  getLLMProvider.mockReset();
});

describe("POST /api/analyze", () => {
  it("streams the contract's analysis events in order with increasing seq numbers", async () => {
    const response = await analyze(post({ runId: RUN, briefing: "Youth unemployment and flooding" }));

    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const raw = await readRaw(response);
    const events = parseEvents(raw);

    expect(events.map((e) => [e.type, e.payload.stepId])).toEqual([
      ["step.started", "analyze"],
      ["step.completed", "analyze"],
      ["step.started", "references"],
      ["step.completed", "references"],
      ["priorities.proposed", undefined],
      ["run.completed", undefined],
    ]);
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(events.every((e) => e.runId === RUN)).toBe(true);

    expect(events[0].payload).toEqual({ stepId: "analyze", label: "Analyzing regional briefing" });
    expect(events[1].payload).toEqual({ stepId: "analyze", summary: expect.stringMatching(/themes?/) });
    expect(events[3].payload).toEqual({
      stepId: "references",
      summary: expect.stringMatching(/reference notes/),
    });
    expect(events[5].payload).toEqual({});

    // priorities.proposed carries exactly { id, text } items.
    const priorities = events[4].payload.priorities as Array<Record<string, unknown>>;
    expect(priorities).toHaveLength(3);
    expect(priorities.every((p) => Object.keys(p).sort().join() === "id,text")).toBe(true);
  });

  it("writes each event as a single data: line followed by a blank line", async () => {
    const raw = await readRaw(await analyze(post({ runId: RUN, briefing: "Flooding" })));
    const blocks = raw.split("\n\n").filter(Boolean);
    expect(blocks).toHaveLength(6);
    for (const block of blocks) {
      expect(block.startsWith("data: {")).toBe(true);
      expect(block.split("\n")).toHaveLength(1);
    }
  });

  it("rejects an empty briefing with a 400 JSON error", async () => {
    const response = await analyze(post({ runId: RUN, briefing: "   " }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_request" } });
  });

  it("rejects invalid JSON", async () => {
    const response = await analyze(post("{oops"));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_json" } });
  });
});

describe("POST /api/generate", () => {
  it("streams provider text as response.delta events and completes", async () => {
    const provider = fakeProvider([
      { type: "text", text: "## Executive Summary\n" },
      { type: "text", text: "Focus on **drainage**." },
      { type: "finish", reason: "stop" },
    ]);
    getLLMProvider.mockReturnValue(provider);

    const events = await readEvents(await generate(post(validGenerateBody)));

    expect(events.map((e) => e.type)).toEqual(["response.delta", "response.delta", "run.completed"]);
    expect(events.map((e) => e.payload.text).join("")).toBe(
      "## Executive Summary\nFocus on **drainage**.",
    );
    expect(events.at(-1)?.payload).toEqual({});

    // The briefing and approved priorities are passed to the model as instructions.
    const [call] = provider.calls;
    expect(call.instructions).toContain("Solana is a coastal region with flooding.");
    expect(call.instructions).toContain("1. Improve drainage maintenance");
    expect(call.instructions).toContain("## Risks and Mitigation");
    expect(call.messages).toEqual(validGenerateBody.messages);
  });

  it("reports an empty model response as run.failed", async () => {
    getLLMProvider.mockReturnValue(fakeProvider([{ type: "text", text: "  " }, { type: "finish", reason: "stop" }]));

    const events = await readEvents(await generate(post(validGenerateBody)));

    expect(events.at(-1)).toMatchObject({
      type: "run.failed",
      payload: { code: "empty_response", retryable: true },
    });
  });

  it("converts a provider failure mid-stream into run.failed", async () => {
    getLLMProvider.mockReturnValue(
      fakeProvider(async function* () {
        yield { type: "text", text: "Partial" } as StreamChunk;
        throw new ProviderRequestError("Provider exploded", 502, "provider_failed", true);
      }),
    );

    const events = await readEvents(await generate(post(validGenerateBody)));

    expect(events.map((e) => e.type)).toEqual(["response.delta", "run.failed"]);
    expect(events[1].payload).toEqual({
      code: "provider_failed",
      message: "Provider exploded",
      retryable: true,
    });
  });

  it("returns a JSON error before streaming when the provider is not configured", async () => {
    getLLMProvider.mockImplementation(() => {
      throw new ProviderConfigurationError("OPENAI_API_KEY is not set.");
    });

    const response = await generate(post(validGenerateBody));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: {
        code: "provider_not_configured",
        message: "OPENAI_API_KEY is not set.",
        retryable: false,
      },
    });
  });

  it("maps provider request errors (e.g. rate limits) to HTTP errors", async () => {
    getLLMProvider.mockReturnValue({
      name: "fake",
      model: "m",
      streamText: () =>
        Promise.reject(new ProviderRequestError("Slow down", 429, "provider_rate_limited", true)),
    });

    const response = await generate(post(validGenerateBody));
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      error: { code: "provider_rate_limited", retryable: true },
    });
  });

  it("validates the request body", async () => {
    const response = await generate(post({ ...validGenerateBody, priorities: [] }));
    expect(response.status).toBe(400);
    expect(getLLMProvider).not.toHaveBeenCalled();
  });
});
