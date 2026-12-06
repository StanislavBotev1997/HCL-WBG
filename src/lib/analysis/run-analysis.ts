import { sleep, type SSEProducerContext } from "@/lib/streaming/sse-server";
import { derivePriorities, summarizeBriefing, summarizeReferences } from "./derive-priorities";

export interface RunAnalysisOptions {
  briefing: string;
  /** Artificial delay between steps, to make the mocked progress visible. */
  stepDelayMs?: number;
}

export const ANALYSIS_STEP_LABELS = {
  analyze: "Analyzing regional briefing",
  references: "Checking reference notes",
} as const;

/**
 * Produces the contract's analysis event sequence:
 *   step.started(analyze) → step.completed(analyze) →
 *   step.started(references) → step.completed(references) →
 *   priorities.proposed → run.completed
 */
export async function runAnalysis(
  { emit, signal }: SSEProducerContext,
  { briefing, stepDelayMs = 800 }: RunAnalysisOptions,
): Promise<void> {
  emit("step.started", { stepId: "analyze", label: ANALYSIS_STEP_LABELS.analyze });
  await sleep(stepDelayMs, signal);
  emit("step.completed", { stepId: "analyze", summary: summarizeBriefing(briefing) });

  emit("step.started", { stepId: "references", label: ANALYSIS_STEP_LABELS.references });
  await sleep(stepDelayMs, signal);
  emit("step.completed", { stepId: "references", summary: summarizeReferences(briefing) });

  // "Preparing suggested priorities" is shown client-side between these events.
  await sleep(stepDelayMs, signal);
  emit("priorities.proposed", { priorities: derivePriorities(briefing) });
  emit("run.completed", {});
}
