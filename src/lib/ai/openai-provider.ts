import "server-only";

import OpenAI from "openai";
import { streamFailure, toProviderError } from "./openai-errors";
import type { LLMProvider, StreamChunk, StreamTextRequest } from "./provider";

export interface OpenAIProviderConfig {
  apiKey: string;
  model: string;
  /**
   * Optional base URL. Azure OpenAI's v1 API
   * (`https://<resource>.openai.azure.com/openai/v1/`) works with the same
   * client when the deployment name is used as the model.
   */
  baseURL?: string;
  /** Overridable for tests. */
  fetch?: typeof fetch;
}

/** OpenAI implementation of {@link LLMProvider} using the Responses API. */
export function createOpenAIProvider(config: OpenAIProviderConfig): LLMProvider {
  const client = new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseURL,
    maxRetries: 1,
    fetch: config.fetch,
  });

  return {
    name: "openai",
    model: config.model,

    async streamText({ instructions, messages, signal }: StreamTextRequest) {
      let stream: AsyncIterable<OpenAI.Responses.ResponseStreamEvent>;
      try {
        stream = await client.responses.create(
          {
            model: config.model,
            instructions,
            input: messages.map((m) => ({ role: m.role, content: m.content })),
            stream: true,
            store: false,
          },
          { signal },
        );
      } catch (error) {
        throw toProviderError(error, config.model);
      }

      return (async function* (): AsyncGenerator<StreamChunk> {
        try {
          for await (const event of stream) {
            switch (event.type) {
              case "response.output_text.delta":
                if (event.delta) yield { type: "text", text: event.delta };
                break;
              case "response.completed":
                yield { type: "finish", reason: "stop" };
                return;
              case "response.incomplete":
                yield { type: "finish", reason: "length" };
                return;
              case "response.failed":
                throw streamFailure("provider_failed", "The AI provider could not complete the response.");
              case "error":
                throw streamFailure("provider_stream_error", "The AI provider reported an error while streaming.");
              default:
                break;
            }
          }
        } catch (error) {
          throw toProviderError(error, config.model);
        }
      })();
    },
  };
}
