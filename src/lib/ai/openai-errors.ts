import "server-only";

import OpenAI from "openai";
import { ProviderRequestError } from "./provider";

/**
 * Maps OpenAI SDK errors (also raised for OpenAI-compatible endpoints) to
 * messages that are safe to show end users. Never includes keys or raw
 * upstream bodies.
 */
export function toProviderError(error: unknown, model: string): Error {
  if (error instanceof ProviderRequestError) return error;
  if (error instanceof OpenAI.APIUserAbortError) return error;
  if (error instanceof OpenAI.APIConnectionError) {
    return new ProviderRequestError(
      "Could not connect to the AI provider. Please try again.",
      502,
      "provider_unreachable",
      true,
    );
  }
  if (error instanceof OpenAI.APIError) {
    switch (error.status) {
      case 401:
      case 403:
        return new ProviderRequestError(
          "The AI provider rejected the server's credentials. Check the API key configuration.",
          502,
          "provider_auth",
          false,
        );
      case 404:
        return new ProviderRequestError(
          `The configured model "${model}" is not available. Check the model configuration.`,
          502,
          "provider_model_not_found",
          false,
        );
      case 429:
        return new ProviderRequestError(
          "The AI provider is rate limiting requests. Please wait a moment and retry.",
          429,
          "provider_rate_limited",
          true,
        );
      case 400:
      case 422:
        return new ProviderRequestError(
          "The AI provider rejected the request.",
          502,
          "provider_bad_request",
          false,
        );
      default:
        return new ProviderRequestError(
          "The AI provider returned an error. Please try again.",
          502,
          "provider_error",
          true,
        );
    }
  }
  return error instanceof Error ? error : new Error(String(error));
}

export function streamFailure(code: string, message: string): ProviderRequestError {
  return new ProviderRequestError(message, 502, code, true);
}
