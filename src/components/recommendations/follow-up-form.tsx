"use client";

import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FOLLOW_UP_MAX_LENGTH } from "@/lib/validation/schemas";

interface FollowUpFormProps {
  onSubmit: (question: string) => void;
  disabled: boolean;
}

export function FollowUpForm({ onSubmit, disabled }: FollowUpFormProps) {
  const inputId = useId();
  const hintId = useId();
  const [question, setQuestion] = useState("");
  const trimmed = question.trim();
  const canSubmit = !disabled && trimmed.length > 0 && trimmed.length <= FOLLOW_UP_MAX_LENGTH;

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSubmit) return;
    onSubmit(trimmed);
    setQuestion("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <form
      onSubmit={submit}
      className="rounded-xl border bg-card p-2 shadow-xs transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20"
    >
      <label htmlFor={inputId} className="sr-only">
        Ask a follow-up question
      </label>
      <div className="flex items-end gap-2">
        <Textarea
          id={inputId}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Ask a follow-up, e.g. “How could the apprenticeship pilot be funded?”"
          aria-describedby={hintId}
          rows={1}
          maxLength={FOLLOW_UP_MAX_LENGTH}
          className="max-h-40 min-h-10 resize-none border-0 bg-transparent px-2 py-2 text-[0.9375rem] shadow-none focus-visible:ring-0 md:text-[0.9375rem]"
        />
        <Button
          type="submit"
          size="icon-lg"
          disabled={!canSubmit}
          aria-label="Send follow-up question"
          className="mb-0.5 shrink-0"
        >
          <ArrowUp aria-hidden="true" />
        </Button>
      </div>
      <p id={hintId} className="px-2 pt-1 text-[0.7rem] text-muted-foreground">
        {disabled
          ? "You can ask a follow-up once the current response has finished."
          : "Enter to send · Shift + Enter for a new line"}
      </p>
    </form>
  );
}
