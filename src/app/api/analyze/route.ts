import { runAnalysis } from "@/lib/analysis/run-analysis";
import { createSSEResponse, jsonError } from "@/lib/streaming/sse-server";
import { analyzeRequestSchema } from "@/lib/validation/schemas";

/**
 * POST /api/analyze
 *
 * Mocked analysis that streams progress and three suggested priorities as SSE.
 * Body: { runId: string, briefing: string }
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid_json", "The request body must be valid JSON.");
  }

  const parsed = analyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      400,
      "invalid_request",
      parsed.error.issues[0]?.message ?? "Invalid request.",
      { details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
    );
  }

  const { runId, briefing } = parsed.data;
  const stepDelayMs = Number(process.env.ANALYZE_STEP_DELAY_MS ?? 800);

  return createSSEResponse({
    runId,
    requestSignal: request.signal,
    producer: (context) => runAnalysis(context, { briefing, stepDelayMs }),
    onError: () => ({
      code: "analysis_failed",
      message: "The analysis could not be completed. Please try again.",
      retryable: true,
    }),
  });
}
