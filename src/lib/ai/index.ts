import "server-only";

import { createOpenAICompatibleProvider } from "./openai-compatible-provider";
import { createOpenAIProvider } from "./openai-provider";
import { ProviderConfigurationError, type LLMProvider } from "./provider";

export * from "./provider";

type Env = Record<string, string | undefined>;

const read = (env: Env, name: string) => env[name]?.trim() || undefined;

function required(env: Env, name: string): string {
  const value = read(env, name);
  if (!value) {
    throw new ProviderConfigurationError(
      `${name} is not set. Add it to .env.local and restart the server.`,
    );
  }
  return value;
}

/**
 * Resolves the configured LLM provider from environment variables.
 *
 * This is the only place that knows which provider is in use; API routes and
 * the frontend depend on the `LLMProvider` interface alone.
 *
 * - `AI_PROVIDER=openai` (default): OpenAI Responses API.
 *   `OPENAI_API_KEY`, `OPENAI_MODEL`, optional `OPENAI_BASE_URL`
 *   (e.g. an Azure OpenAI v1 endpoint).
 * - `AI_PROVIDER=openai-compatible`: Chat Completions on any compatible
 *   endpoint (Gemini free tier, Groq, Ollama…).
 *   `LLM_BASE_URL`, `LLM_MODEL`, optional `LLM_API_KEY`.
 *
 * A dedicated Azure OpenAI provider would be one more case here.
 */
export function getLLMProvider(env: Env = process.env): LLMProvider {
  const provider = (read(env, "AI_PROVIDER") ?? "openai").toLowerCase();

  switch (provider) {
    case "openai":
      return createOpenAIProvider({
        apiKey: required(env, "OPENAI_API_KEY"),
        model: required(env, "OPENAI_MODEL"),
        baseURL: read(env, "OPENAI_BASE_URL"),
      });
    case "openai-compatible":
      return createOpenAICompatibleProvider({
        baseURL: required(env, "LLM_BASE_URL"),
        model: required(env, "LLM_MODEL"),
        apiKey: read(env, "LLM_API_KEY"),
      });
    default:
      throw new ProviderConfigurationError(
        `Unsupported AI_PROVIDER "${provider}". Use "openai" or "openai-compatible".`,
      );
  }
}
