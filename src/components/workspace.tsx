"use client";

import { useEffect, useMemo, useRef } from "react";
import { AlertCircle, Info, RefreshCw } from "lucide-react";
import { AnalysisProgress } from "@/components/analysis/analysis-progress";
import { BriefingForm } from "@/components/briefing/briefing-form";
import { AppHeader } from "@/components/layout/app-header";
import { StageStepper } from "@/components/layout/stage-stepper";
import { PrioritiesReview } from "@/components/priorities/priorities-review";
import { RecommendationsWorkspace } from "@/components/recommendations/recommendations-workspace";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useWorkflow } from "@/hooks/use-workflow";
import { canNavigateTo, type WorkflowState } from "@/lib/workflow/reducer";
import type { Stage } from "@/types";

const STAGE_COPY: Record<Stage, { title: string; description: string }> = {
  briefing: {
    title: "Start your regional analysis",
    description:
      "Paste a country or regional briefing. We'll identify the key challenges, check them against reference notes and suggest priorities for you to review.",
  },
  priorities: {
    title: "Review suggested priorities",
    description:
      "Edit, remove or add priorities, then approve the ones the recommendations should focus on.",
  },
  recommendations: {
    title: "AI recommendations",
    description:
      "Practical actions shaped around your approved priorities. Ask follow-up questions to explore options in more depth.",
  },
};

interface WorkspaceProps {
  initialState?: WorkflowState;
}

export function Workspace({ initialState }: WorkspaceProps) {
  const { state, actions } = useWorkflow(initialState);
  const { stage, analysis, generation, messages, priorities } = state;

  // Depends on `priorities` only, so it stays stable while a response streams.
  const approvedPriorities = useMemo(() => priorities.filter((p) => p.approved), [priorities]);
  const completedStages = useMemo(() => {
    const done = new Set<Stage>();
    if (analysis.status === "success") done.add("briefing");
    if (messages.length > 0) done.add("priorities");
    if (generation.status === "success") done.add("recommendations");
    return done;
  }, [analysis.status, messages.length, generation.status]);

  const isAnalyzing = analysis.status === "running";
  const hasWork = state.briefing.length > 0 || analysis.status !== "idle";

  // Move focus to the stage heading on stage changes (not on first render),
  // so keyboard and screen reader users land at the start of the new content.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousStage = useRef(stage);
  useEffect(() => {
    if (previousStage.current !== stage) {
      previousStage.current = stage;
      headingRef.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    }
  }, [stage]);

  const copy = STAGE_COPY[stage];

  return (
    <>
      <AppHeader onStartOver={hasWork ? actions.startOver : undefined} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-10 sm:px-6 sm:pt-8">
        <StageStepper
          current={stage}
          completed={completedStages}
          canNavigateTo={(target) => canNavigateTo(state, target)}
          onNavigate={actions.goTo}
        />

        <div className="mx-auto mt-8 max-w-3xl sm:mt-10">
          <div className="mb-6">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-2xl font-semibold tracking-tight outline-none sm:text-[1.75rem]"
            >
              {copy.title}
            </h1>
            <p className="mt-2 max-w-2xl text-[0.9375rem] leading-relaxed text-muted-foreground">
              {copy.description}
            </p>
          </div>

          {stage === "briefing" ? (
            <div className="space-y-6">
              <div className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
                <BriefingForm
                  briefing={state.briefing}
                  onBriefingChange={actions.setBriefing}
                  onLoadExample={actions.loadExample}
                  onAnalyze={actions.analyze}
                  isAnalyzing={isAnalyzing}
                  hasCurrentAnalysis={analysis.status === "success"}
                  onContinue={() => actions.goTo("priorities")}
                />
              </div>

              {isAnalyzing ? (
                <AnalysisProgress steps={analysis.steps} onCancel={actions.cancelAnalysis} />
              ) : null}

              {analysis.status === "error" ? (
                <Alert variant="destructive" className="border-destructive/30 bg-destructive/5">
                  <AlertCircle aria-hidden="true" />
                  <AlertTitle>The analysis could not be completed</AlertTitle>
                  <AlertDescription>{analysis.error?.message}</AlertDescription>
                  {analysis.error?.retryable ? (
                    <AlertAction>
                      <Button size="sm" variant="outline" onClick={actions.analyze}>
                        <RefreshCw aria-hidden="true" />
                        Retry
                      </Button>
                    </AlertAction>
                  ) : null}
                </Alert>
              ) : null}

              {analysis.status === "cancelled" ? (
                <Alert role="status">
                  <Info aria-hidden="true" />
                  <AlertTitle>Analysis cancelled</AlertTitle>
                  <AlertDescription>
                    Your briefing is unchanged. Start the analysis again whenever you&apos;re ready.
                  </AlertDescription>
                </Alert>
              ) : null}
            </div>
          ) : null}

          {stage === "priorities" ? (
            <PrioritiesReview
              priorities={priorities}
              hasRecommendations={messages.length > 0}
              onUpdate={actions.updatePriority}
              onRemove={actions.removePriority}
              onToggle={actions.togglePriority}
              onApproveAll={actions.approveAllPriorities}
              onAdd={actions.addPriority}
              onBack={() => actions.goTo("briefing")}
              onGenerate={actions.generate}
              onViewRecommendations={() => actions.goTo("recommendations")}
            />
          ) : null}

          {stage === "recommendations" ? (
            <RecommendationsWorkspace
              approvedPriorities={approvedPriorities}
              messages={messages}
              generation={generation}
              onStop={actions.stopGeneration}
              onRetry={actions.retry}
              onFollowUp={actions.askFollowUp}
              onBack={() => actions.goTo("priorities")}
            />
          ) : null}
        </div>
      </main>
    </>
  );
}
