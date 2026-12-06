import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { AnalysisStep, AnalysisStepId, StepStatus } from "@/types";

/** Fallback copy; labels and summaries from the server events take precedence. */
const STEPS: { id: AnalysisStepId; label: string; description: string }[] = [
  {
    id: "analyze",
    label: "Analyzing regional briefing",
    description: "Identifying challenges, constraints and time horizon",
  },
  {
    id: "references",
    label: "Checking reference notes",
    description: "Matching the briefing against jobs, transport and flooding notes",
  },
  {
    id: "prioritize",
    label: "Preparing suggested priorities",
    description: "Drafting practical priorities for your review",
  },
];

interface AnalysisProgressProps {
  steps: Record<AnalysisStepId, AnalysisStep>;
  onCancel: () => void;
}

export function AnalysisProgress({ steps, onCancel }: AnalysisProgressProps) {
  const labelOf = (id: AnalysisStepId) =>
    steps[id].label ?? STEPS.find((s) => s.id === id)?.label ?? id;
  const completedCount = STEPS.filter((s) => steps[s.id].status === "complete").length;
  const runningStep = STEPS.find((s) => steps[s.id].status === "running");
  // Count a running step as half done so the bar moves as soon as work starts.
  const percent = Math.round(((completedCount + (runningStep ? 0.5 : 0)) / STEPS.length) * 100);
  const statusText = runningStep
    ? `${labelOf(runningStep.id)}…`
    : completedCount === STEPS.length
      ? "Analysis complete."
      : "Starting analysis…";

  return (
    <section
      aria-labelledby="analysis-progress-title"
      className="rounded-xl border bg-card p-5 shadow-xs sm:p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="analysis-progress-title" className="text-base font-semibold">
            Analyzing your briefing
          </h2>
          {/* Announced to screen readers as each step progresses. */}
          <p className="mt-0.5 text-sm text-muted-foreground" role="status" aria-live="polite">
            {statusText}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onCancel}>
          <X aria-hidden="true" />
          Cancel
        </Button>
      </div>

      <Progress value={percent} className="mt-5 h-1.5" aria-label="Analysis progress" />

      <ol className="mt-5 space-y-1">
        {STEPS.map((step, index) => {
          const { status, summary } = steps[step.id];
          return (
            <li
              key={step.id}
              className={cn(
                "flex items-start gap-3 rounded-lg px-2 py-2.5 transition-colors",
                status === "running" && "bg-accent/60",
              )}
            >
              <StepIcon status={status} index={index} />
              <div className="min-w-0">
                <p
                  className={cn(
                    "text-sm font-medium",
                    status === "pending" && "text-muted-foreground",
                  )}
                >
                  {labelOf(step.id)}
                  <span className="sr-only">
                    {status === "complete" ? " (done)" : status === "running" ? " (in progress)" : " (pending)"}
                  </span>
                </p>
                {status === "complete" && summary ? (
                  <p className="text-xs text-foreground/75">{summary}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">{step.description}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function StepIcon({ status, index }: { status: StepStatus; index: number }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-[0.7rem] font-semibold",
        status === "complete" && "border-success/30 bg-success/10 text-success",
        status === "running" && "border-primary/40 bg-card text-primary",
        status === "pending" && "bg-muted text-muted-foreground",
      )}
    >
      {status === "complete" ? (
        <Check className="size-3.5" strokeWidth={3} />
      ) : status === "running" ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        index + 1
      )}
    </span>
  );
}
