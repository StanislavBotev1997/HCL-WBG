"use client";

import { memo, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { PRIORITY_MAX_LENGTH } from "@/lib/validation/schemas";
import type { EditablePriority } from "@/types";

interface PriorityItemProps {
  priority: EditablePriority;
  index: number;
  onUpdate: (id: string, text: string) => void;
  onRemove: (id: string) => void;
  onToggle: (id: string) => void;
}

export const PriorityItem = memo(function PriorityItem({
  priority,
  index,
  onUpdate,
  onRemove,
  onToggle,
}: PriorityItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(priority.text);
  const [error, setError] = useState<string | null>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const restoreFocusRef = useRef(false);
  const titleId = useId();
  const errorId = useId();

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      editButtonRef.current?.focus();
    }
  }, [isEditing]);

  const startEditing = () => {
    setDraft(priority.text);
    setError(null);
    setIsEditing(true);
  };

  const cancel = () => {
    restoreFocusRef.current = true;
    setIsEditing(false);
    setError(null);
  };

  const save = () => {
    const text = draft.trim();
    if (!text) {
      setError("Priority text cannot be empty.");
      inputRef.current?.focus();
      return;
    }
    if (text.length > PRIORITY_MAX_LENGTH) {
      setError(`Keep priorities under ${PRIORITY_MAX_LENGTH} characters.`);
      return;
    }
    onUpdate(priority.id, text);
    restoreFocusRef.current = true;
    setIsEditing(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  };

  return (
    <li
      className={cn(
        "group relative rounded-xl border bg-card p-4 shadow-xs transition-[border-color,box-shadow,background-color] duration-200",
        priority.approved
          ? "border-primary/40 ring-1 ring-primary/15"
          : "border-border hover:border-foreground/20",
      )}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="checkbox"
          aria-checked={priority.approved}
          aria-label={`Approve priority ${index + 1}`}
          onClick={() => onToggle(priority.id)}
          disabled={isEditing}
          className={cn(
            "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors outline-none",
            "focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50",
            priority.approved
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input bg-card hover:border-primary/60",
          )}
        >
          {priority.approved ? <Check className="size-3.5" strokeWidth={3} /> : null}
        </button>

        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Priority {index + 1}</span>
            {priority.approved ? (
              <Badge className="bg-accent font-medium text-accent-foreground">Approved</Badge>
            ) : null}
          </div>

          {isEditing ? (
            <div className="space-y-2">
              <label htmlFor={`${titleId}-input`} className="sr-only">
                Edit priority {index + 1}
              </label>
              <Textarea
                id={`${titleId}-input`}
                ref={inputRef}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={onKeyDown}
                aria-invalid={Boolean(error) || undefined}
                aria-describedby={error ? errorId : undefined}
                rows={2}
                className="min-h-16 bg-card text-sm"
              />
              {error ? (
                <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
                  {error}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">Press Enter to save, Esc to cancel.</p>
              )}
              <div className="flex gap-2">
                <Button size="sm" onClick={save}>
                  <Check aria-hidden="true" />
                  Save
                </Button>
                <Button size="sm" variant="ghost" onClick={cancel}>
                  <X aria-hidden="true" />
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <p id={titleId} className="text-[0.9375rem] leading-snug font-medium text-foreground">
              {priority.text}
            </p>
          )}
        </div>

        {!isEditing ? (
          <div className="flex shrink-0 gap-0.5">
            <Button
              ref={editButtonRef}
              variant="ghost"
              size="icon-sm"
              onClick={startEditing}
              aria-label={`Edit priority ${index + 1}`}
              title="Edit"
            >
              <Pencil aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onRemove(priority.id)}
              aria-label={`Remove priority ${index + 1}`}
              title="Remove"
              className="hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </div>
    </li>
  );
});
