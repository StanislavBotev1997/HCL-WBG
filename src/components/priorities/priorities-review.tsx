"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCheck, ListChecks, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MAX_PRIORITIES } from "@/lib/validation/schemas";
import type { EditablePriority } from "@/types";
import { AddPriorityForm } from "./add-priority-form";
import { PriorityItem } from "./priority-item";

interface PrioritiesReviewProps {
  priorities: EditablePriority[];
  /** True when recommendations already exist for the current approval set. */
  hasRecommendations: boolean;
  onUpdate: (id: string, text: string) => void;
  onRemove: (id: string) => void;
  onToggle: (id: string) => void;
  onApproveAll: () => void;
  onAdd: (text: string) => void;
  onBack: () => void;
  onGenerate: () => void;
  onViewRecommendations: () => void;
}

export function PrioritiesReview({
  priorities,
  hasRecommendations,
  onUpdate,
  onRemove,
  onToggle,
  onApproveAll,
  onAdd,
  onBack,
  onGenerate,
  onViewRecommendations,
}: PrioritiesReviewProps) {
  const [isAdding, setIsAdding] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);

  const approvedCount = priorities.filter((p) => p.approved).length;
  const allApproved = priorities.length > 0 && approvedCount === priorities.length;
  const canAdd = priorities.length < MAX_PRIORITIES;

  const handleRemove = (id: string) => {
    onRemove(id);
    // The removed item's buttons disappear; keep focus in a predictable place.
    listRef.current?.focus();
  };

  return (
    <div className="space-y-6">
      <div
        ref={listRef}
        tabIndex={-1}
        className="space-y-3 outline-none"
        aria-describedby="approval-status"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id="approval-status" className="text-sm text-muted-foreground" aria-live="polite">
            <span className="font-medium text-foreground">{approvedCount}</span> of{" "}
            {priorities.length} {priorities.length === 1 ? "priority" : "priorities"} approved
          </p>
          {priorities.length > 0 && !allApproved ? (
            <Button variant="outline" size="sm" onClick={onApproveAll}>
              <CheckCheck aria-hidden="true" />
              Approve all
            </Button>
          ) : null}
        </div>

        {priorities.length > 0 ? (
          <ul className="space-y-3" aria-label="Suggested priorities">
            {priorities.map((priority, index) => (
              <PriorityItem
                key={priority.id}
                priority={priority}
                index={index}
                onUpdate={onUpdate}
                onRemove={handleRemove}
                onToggle={onToggle}
              />
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center rounded-xl border border-dashed bg-card px-6 py-10 text-center">
            <ListChecks aria-hidden="true" className="size-8 text-muted-foreground/60" />
            <p className="mt-3 text-sm font-medium">No priorities yet</p>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              Add at least one priority, or go back and re-analyze the briefing.
            </p>
          </div>
        )}

        {isAdding ? (
          <AddPriorityForm
            onAdd={onAdd}
            onClose={() => {
              setIsAdding(false);
              requestAnimationFrame(() => addButtonRef.current?.focus());
            }}
          />
        ) : (
          <Button
            ref={addButtonRef}
            variant="outline"
            className="h-10 w-full border-dashed text-muted-foreground hover:text-foreground"
            onClick={() => setIsAdding(true)}
            disabled={!canAdd}
          >
            <Plus aria-hidden="true" />
            {canAdd ? "Add priority" : `Maximum of ${MAX_PRIORITIES} priorities`}
          </Button>
        )}
      </div>

      <div className="flex flex-col-reverse gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" size="lg" className="px-3" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          Back to briefing
        </Button>

        <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
          {hasRecommendations ? (
            <Button size="lg" className="px-4" onClick={onViewRecommendations}>
              View recommendations
              <ArrowRight aria-hidden="true" />
            </Button>
          ) : (
            <Button
              size="lg"
              className="px-4"
              onClick={onGenerate}
              disabled={approvedCount === 0}
              aria-describedby="generate-hint"
            >
              <Sparkles aria-hidden="true" />
              Generate recommendations
            </Button>
          )}
          <p id="generate-hint" className="text-xs text-muted-foreground sm:text-right">
            {approvedCount === 0
              ? "Approve at least one priority to continue."
              : `Recommendations will use the ${approvedCount} approved ${approvedCount === 1 ? "priority" : "priorities"}.`}
          </p>
        </div>
      </div>
    </div>
  );
}
