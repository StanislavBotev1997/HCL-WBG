/**
 * Provider-agnostic contract for streaming text generation.
 *
 * API routes depend only on this interface, so swapping OpenAI for Azure
 * OpenAI (or anything else) is a change in `lib/ai/index.ts`, not in the
 * routes or the frontend.
 */

export interface LLMMessage {
  role: "user" | "assistant";
  content: string;
}

export interface StreamTextRequest {
  /** System-level instructions. */
  instructions: string;
  /** Conversation history, oldest first; the last message is from the user. */
  messages: LLMMessage[];
  /** Aborts the upstream request (e.g. when the browser disconnects). */
  signal?: AbortSignal;
}

export type StreamChunk =
  | { type: "text"; text: string }
  | { type: "finish"; reason: "stop" | "length" };

export interface LLMProvider {
  readonly name: string;
  readonly model: string;
  /**
   * Starts a streaming completion. The returned promise resolves once the
   * provider has accepted the request (so auth/model errors surface before
   * any bytes are streamed to the client) and yields chunks afterwards.
   */
  streamText(request: StreamTextRequest): Promise<AsyncIterable<StreamChunk>>;
}

/** Missing or invalid server configuration (e.g. no API key). */
export class ProviderConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderConfigurationError";
  }
}

/** A failure reported by the upstream provider, mapped to a safe message. */
export class ProviderRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    /** Whether retrying the same request could succeed (rate limits, outages). */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ProviderRequestError";
  }
}
