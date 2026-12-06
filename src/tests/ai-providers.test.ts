// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { getLLMProvider, ProviderConfigurationError, ProviderRequestError } from "@/lib/ai";
import { createOpenAICompatibleProvider } from "@/lib/ai/openai-compatible-provider";
import { createOpenAIProvider } from "@/lib/ai/openai-provider";
import type { StreamChunk } from "@/lib/ai/provider";

/** An upstream SSE response, as an OpenAI-compatible server would send it. */
function upstreamSSE(events: unknown[]): Response {
  const body = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
}

async function collect(iterable: AsyncIterable<StreamChunk>): Promise<StreamChunk[]> {
  const chunks: StreamChunk[] = [];
  for await (const chunk of iterable) chunks.push(chunk);
  return chunks;
}

const request = {
  instructions: "You are a policy analyst.",
  messages: [{ role: "user" as const, content: "Generate recommendations" }],
};

describe("getLLMProvider", () => {
  it("defaults to the OpenAI provider", () => {
    const provider = getLLMProvider({ OPENAI_API_KEY: "sk-test", OPENAI_MODEL: "model-a" });
    expect(provider).toMatchObject({ name: "openai", model: "model-a" });
  });

  it("selects the OpenAI-compatible provider (free-tier / local models)", () => {
    const provider = getLLMProvider({
      AI_PROVIDER: "openai-compatible",
      LLM_BASE_URL: "http://localhost:11434/v1",
      LLM_MODEL: "llama3.2",
    });
    expect(provider).toMatchObject({ name: "openai-compatible", model: "llama3.2" });
  });

  it.each([
    [{ OPENAI_MODEL: "m" }, /OPENAI_API_KEY/],
    [{ OPENAI_API_KEY: "k" }, /OPENAI_MODEL/],
    [{ AI_PROVIDER: "openai-compatible", LLM_MODEL: "m" }, /LLM_BASE_URL/],
    [{ AI_PROVIDER: "unknown" }, /Unsupported AI_PROVIDER/],
  ])("throws a configuration error for %j", (env, message) => {
    expect(() => getLLMProvider(env)).toThrow(ProviderConfigurationError);
    expect(() => getLLMProvider(env)).toThrow(message);
  });
});

describe("OpenAI-compatible provider (Chat Completions)", () => {
  it("streams content deltas and the finish reason", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      upstreamSSE([
        { id: "c1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant" } }] },
        { id: "c1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { content: "## Executive " } }] },
        { id: "c1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { content: "Summary" } }] },
        { id: "c1", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
      ]),
    );
    const provider = createOpenAICompatibleProvider({
      baseURL: "http://llm.test/v1",
      model: "free-model",
      fetch: fetchMock,
    });

    const chunks = await collect(await provider.streamText(request));

    expect(chunks).toEqual([
      { type: "text", text: "## Executive " },
      { type: "text", text: "Summary" },
      { type: "finish", reason: "stop" },
    ]);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("http://llm.test/v1/chat/completions");
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ model: "free-model", stream: true });
    expect(body.messages[0]).toEqual({ role: "system", content: request.instructions });
    expect(body.messages[1]).toEqual(request.messages[0]);
  });

  it("maps an auth failure to a non-retryable provider error", async () => {
    const provider = createOpenAICompatibleProvider({
      baseURL: "http://llm.test/v1",
      model: "free-model",
      apiKey: "bad",
      fetch: (async () =>
        Response.json({ error: { message: "invalid key" } }, { status: 401 })) as unknown as typeof fetch,
    });

    const error = await provider.streamText(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderRequestError);
    expect(error).toMatchObject({ code: "provider_auth", retryable: false });
  });

  it("maps rate limiting to a retryable provider error", async () => {
    const provider = createOpenAICompatibleProvider({
      baseURL: "http://llm.test/v1",
      model: "free-model",
      fetch: (async () =>
        Response.json({ error: { message: "slow down" } }, { status: 429 })) as unknown as typeof fetch,
    });

    await expect(provider.streamText(request)).rejects.toMatchObject({
      code: "provider_rate_limited",
      retryable: true,
    });
  });
});

describe("OpenAI provider (Responses API)", () => {
  it("streams output_text deltas until response.completed", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      upstreamSSE([
        { type: "response.created", sequence_number: 0, response: { id: "r1" } },
        { type: "response.output_text.delta", sequence_number: 1, delta: "Hello ", item_id: "i", output_index: 0, content_index: 0 },
        { type: "response.output_text.delta", sequence_number: 2, delta: "world", item_id: "i", output_index: 0, content_index: 0 },
        { type: "response.completed", sequence_number: 3, response: { id: "r1" } },
      ]),
    );
    const provider = createOpenAIProvider({
      apiKey: "sk-test",
      model: "model-a",
      baseURL: "http://openai.test/v1",
      fetch: fetchMock,
    });

    const chunks = await collect(await provider.streamText(request));

    expect(chunks).toEqual([
      { type: "text", text: "Hello " },
      { type: "text", text: "world" },
      { type: "finish", reason: "stop" },
    ]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("http://openai.test/v1/responses");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: "model-a",
      instructions: request.instructions,
      stream: true,
      store: false,
    });
  });

  it("turns response.failed into a retryable stream error", async () => {
    const provider = createOpenAIProvider({
      apiKey: "sk-test",
      model: "model-a",
      baseURL: "http://openai.test/v1",
      fetch: (async () =>
        upstreamSSE([
          { type: "response.output_text.delta", sequence_number: 1, delta: "Part", item_id: "i", output_index: 0, content_index: 0 },
          { type: "response.failed", sequence_number: 2, response: { id: "r1" } },
        ])) as unknown as typeof fetch,
    });

    const iterator = await provider.streamText(request);
    await expect(collect(iterator)).rejects.toMatchObject({
      code: "provider_failed",
      retryable: true,
    });
  });
});
