import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { STAGES, type Stage } from "@/types";

const STAGE_LABELS: Record<Stage, { label: string; description: string }> = {
  briefing: { label: "Briefing", description: "Describe the region" },
  priorities: { label: "Priorities", description: "Review & approve" },
  recommendations: { label: "Recommendations", description: "AI-generated plan" },
};

interface StageStepperProps {
  current: Stage;
  /** Stages that have been completed (shown with a check). */
  completed: ReadonlySet<Stage>;
  canNavigateTo: (stage: Stage) => boolean;
  onNavigate: (stage: Stage) => void;
}

export function StageStepper({ current, completed, canNavigateTo, onNavigate }: StageStepperProps) {
  return (
    <nav aria-label="Analysis progress">
      <ol className="grid grid-cols-3 gap-2 sm:gap-3">
        {STAGES.map((stage, index) => {
          const isCurrent = stage === current;
          const isComplete = completed.has(stage) && !isCurrent;
          const isEnabled = !isCurrent && canNavigateTo(stage);
          const { label, description } = STAGE_LABELS[stage];

          return (
            <li key={stage}>
              <button
                type="button"
                onClick={() => onNavigate(stage)}
                disabled={!isEnabled}
                aria-current={isCurrent ? "step" : undefined}
                className={cn(
                  "group flex w-full flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-center transition-colors outline-none sm:flex-row sm:gap-3 sm:px-3 sm:text-left",
                  "focus-visible:ring-3 focus-visible:ring-ring/40",
                  "disabled:cursor-default",
                  isCurrent && "border-primary/30 bg-accent",
                  !isCurrent && "bg-card",
                  isEnabled && "hover:border-primary/30 hover:bg-accent/60",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold transition-colors",
                    isCurrent && "border-primary bg-primary text-primary-foreground",
                    isComplete && "border-primary/40 bg-card text-primary",
                    !isCurrent && !isComplete && "bg-muted text-muted-foreground",
                  )}
                >
                  {isComplete ? <Check className="size-3.5" strokeWidth={3} /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block text-xs font-medium sm:truncate sm:text-sm",
                      isCurrent ? "text-accent-foreground" : "text-foreground",
                      !isCurrent && !isComplete && !isEnabled && "text-muted-foreground",
                    )}
                  >
                    {label}
                  </span>
                  <span className="hidden truncate text-xs text-muted-foreground sm:block">
                    {description}
                  </span>
                </span>
                <span className="sr-only">
                  {isCurrent ? " (current step)" : isComplete ? " (completed)" : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
