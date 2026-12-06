import "server-only";

import OpenAI from "openai";
import { toProviderError } from "./openai-errors";
import type { LLMProvider, StreamChunk, StreamTextRequest } from "./provider";

export interface OpenAICompatibleProviderConfig {
  /** Optional: local servers such as Ollama do not need a key. */
  apiKey?: string;
  model: string;
  /** e.g. https://generativelanguage.googleapis.com/v1beta/openai/ or http://localhost:11434/v1 */
  baseURL: string;
  /** Overridable for tests. */
  fetch?: typeof fetch;
}

/**
 * {@link LLMProvider} for any OpenAI-compatible Chat Completions endpoint:
 * Google Gemini (free tier), Groq, OpenRouter, Ollama, LM Studio, vLLM…
 */
export function createOpenAICompatibleProvider(
  config: OpenAICompatibleProviderConfig,
): LLMProvider {
  const client = new OpenAI({
    apiKey: config.apiKey || "not-needed",
    baseURL: config.baseURL,
    maxRetries: 1,
    fetch: config.fetch,
  });

  return {
    name: "openai-compatible",
    model: config.model,

    async streamText({ instructions, messages, signal }: StreamTextRequest) {
      let stream: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>;
      try {
        stream = await client.chat.completions.create(
          {
            model: config.model,
            messages: [
              { role: "system", content: instructions },
              ...messages.map((m) => ({ role: m.role, content: m.content })),
            ],
            stream: true,
          },
          { signal },
        );
      } catch (error) {
        throw toProviderError(error, config.model);
      }

      return (async function* (): AsyncGenerator<StreamChunk> {
        try {
          for await (const chunk of stream) {
            const choice = chunk.choices[0];
            if (!choice) continue;
            const text = choice.delta?.content;
            if (text) yield { type: "text", text };
            if (choice.finish_reason) {
              yield { type: "finish", reason: choice.finish_reason === "length" ? "length" : "stop" };
            }
          }
        } catch (error) {
          throw toProviderError(error, config.model);
        }
      })();
    },
  };
}
