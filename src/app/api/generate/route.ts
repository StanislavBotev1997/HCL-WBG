import {
  getLLMProvider,
  ProviderConfigurationError,
  ProviderRequestError,
  type StreamChunk,
} from "@/lib/ai";
import { buildInstructions } from "@/lib/ai/prompt";
import { createSSEResponse, jsonError } from "@/lib/streaming/sse-server";
import { generateRequestSchema } from "@/lib/validation/schemas";

/**
 * POST /api/generate
 *
 * Streams AI recommendations from the configured LLM provider as SSE:
 *   response.delta { text } … then run.completed {} or run.failed.
 * Body: { runId, briefing, priorities: [{ id, text }], messages: [{ role, content }] }
 *
 * Errors that happen before streaming starts (validation, configuration,
 * provider auth/model errors) are returned as JSON with an HTTP status.
 * Errors after streaming starts are sent as a `run.failed` event.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid_json", "The request body must be valid JSON.");
  }

  const parsed = generateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      400,
      "invalid_request",
      parsed.error.issues[0]?.message ?? "Invalid request.",
      { details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
    );
  }

  const { runId, briefing, priorities, messages } = parsed.data;

  // Aborts the upstream LLM call if the browser disconnects or cancels.
  const upstream = new AbortController();
  const abortUpstream = () => upstream.abort();
  request.signal.addEventListener("abort", abortUpstream, { once: true });

  let chunks: AsyncIterable<StreamChunk>;
  try {
    const provider = getLLMProvider();
    chunks = await provider.streamText({
      instructions: buildInstructions({ briefing, priorities }),
      messages,
      signal: upstream.signal,
    });
  } catch (error) {
    request.signal.removeEventListener("abort", abortUpstream);
    if (error instanceof ProviderConfigurationError) {
      console.error("[generate] configuration error:", error.message);
      return jsonError(500, "provider_not_configured", error.message, { retryable: false });
    }
    if (error instanceof ProviderRequestError) {
      console.error("[generate] provider error:", error.code);
      return jsonError(error.status, error.code, error.message, { retryable: error.retryable });
    }
    if (upstream.signal.aborted) {
      return jsonError(499, "client_closed_request", "The request was cancelled.");
    }
    console.error("[generate] unexpected error:", error);
    return jsonError(500, "internal_error", "The recommendations could not be generated.");
  }

  return createSSEResponse({
    runId,
    requestSignal: request.signal,
    producer: async ({ emit, signal }) => {
      signal.addEventListener("abort", abortUpstream, { once: true });
      let receivedText = false;

      for await (const chunk of chunks) {
        if (signal.aborted) return;
        if (chunk.type === "text") {
          if (chunk.text.trim().length > 0) receivedText = true;
          emit("response.delta", { text: chunk.text });
        }
      }

      // The contract requires successful generations to produce non-empty text.
      if (!receivedText) {
        emit("run.failed", {
          code: "empty_response",
          message: "The AI returned an empty response. Please try again.",
          retryable: true,
        });
        return;
      }
      emit("run.completed", {});
    },
    onError: (error) => {
      if (error instanceof ProviderRequestError) {
        return { code: error.code, message: error.message, retryable: error.retryable };
      }
      console.error("[generate] stream error:", error);
      return {
        code: "stream_failed",
        message: "Generation was interrupted by a server error. Please try again.",
        retryable: true,
      };
    },
  });
}
