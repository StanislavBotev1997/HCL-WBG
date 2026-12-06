"use client";

import { AlertCircle, ArrowDown, ArrowLeft, CircleStop, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAutoScroll } from "@/hooks/use-auto-scroll";
import type { GenerationState } from "@/lib/workflow/reducer";
import type { ChatMessage, EditablePriority } from "@/types";
import { FollowUpForm } from "./follow-up-form";
import { MessageItem } from "./message-item";

interface RecommendationsWorkspaceProps {
  approvedPriorities: EditablePriority[];
  messages: ChatMessage[];
  generation: GenerationState;
  onStop: () => void;
  onRetry: () => void;
  onFollowUp: (question: string) => void;
  onBack: () => void;
}

const STATUS_ANNOUNCEMENTS: Record<GenerationState["status"], string> = {
  idle: "",
  streaming: "Generating response…",
  success: "Response complete.",
  error: "Generation failed.",
  cancelled: "Generation stopped.",
};

export function RecommendationsWorkspace({
  approvedPriorities,
  messages,
  generation,
  onStop,
  onRetry,
  onFollowUp,
  onBack,
}: RecommendationsWorkspaceProps) {
  const isStreaming = generation.status === "streaming";
  // A stopped run can always be retried; a failed one only if the server says so.
  const canRetry =
    generation.status === "cancelled" ||
    (generation.status === "error" && (generation.error?.retryable ?? true));
  const lastMessage = messages.at(-1);

  // Re-runs on every content change of the streaming message.
  const { anchorRef, isPinned, scrollToBottom } = useAutoScroll<HTMLDivElement>(
    lastMessage?.content.length,
    isStreaming,
  );

  // Sending a message or retrying is an explicit action: jump to the new content
  // (re-pinning auto-scroll), even if the user had scrolled up.
  const handleFollowUp = (question: string) => {
    onFollowUp(question);
    requestAnimationFrame(scrollToBottom);
  };
  const handleRetry = () => {
    onRetry();
    requestAnimationFrame(scrollToBottom);
  };

  return (
    <div className="space-y-6">
      <section aria-labelledby="approved-priorities-title" className="rounded-xl border bg-card p-4 shadow-xs sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id="approved-priorities-title" className="text-sm font-semibold">
            Approved priorities
          </h2>
          <Button variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            Edit priorities
          </Button>
        </div>
        <ol className="mt-3 grid gap-2 sm:grid-cols-2">
          {approvedPriorities.map((priority, index) => (
            <li
              key={priority.id}
              className="flex gap-2.5 rounded-lg bg-muted/60 px-3 py-2 text-sm leading-snug"
            >
              <span
                aria-hidden="true"
                className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-accent text-[0.7rem] font-semibold text-accent-foreground"
              >
                {index + 1}
              </span>
              <span>{priority.text}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-label="Conversation" className="space-y-4">
        {messages.map((message) => (
          <MessageItem key={message.id} message={message} />
        ))}

        <p className="sr-only" role="status" aria-live="polite">
          {STATUS_ANNOUNCEMENTS[generation.status]}
        </p>

        {generation.status === "error" && generation.error ? (
          <Alert variant="destructive" className="border-destructive/30 bg-destructive/5">
            <AlertCircle aria-hidden="true" />
            <AlertTitle>Generation failed</AlertTitle>
            <AlertDescription>
              {generation.error.message}
              {!generation.error.retryable ? (
                <span className="mt-1 block">
                  Retrying won&apos;t help until this is fixed on the server. You can go back and
                  edit the priorities, or start a new analysis.
                </span>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {isStreaming ? (
            <Button variant="outline" onClick={onStop}>
              <CircleStop aria-hidden="true" />
              Stop generation
            </Button>
          ) : null}
          {canRetry ? (
            <Button variant={generation.status === "error" ? "default" : "outline"} onClick={handleRetry}>
              <RefreshCw aria-hidden="true" />
              Retry
            </Button>
          ) : null}
        </div>

        {/* scroll-mb keeps the newest text above the sticky follow-up box. */}
        <div ref={anchorRef} aria-hidden="true" className="h-px scroll-mb-36" />
      </section>

      {isStreaming && !isPinned ? (
        <div className="pointer-events-none sticky bottom-28 z-10 flex justify-center">
          <Button
            size="sm"
            variant="secondary"
            onClick={scrollToBottom}
            className="pointer-events-auto rounded-full border shadow-md"
          >
            <ArrowDown aria-hidden="true" />
            Jump to latest
          </Button>
        </div>
      ) : null}

      <div className="sticky bottom-0 z-10 -mx-1 bg-gradient-to-t from-background via-background to-background/0 px-1 pt-4 pb-4">
        <FollowUpForm onSubmit={handleFollowUp} disabled={isStreaming} />
      </div>
    </div>
  );
}
