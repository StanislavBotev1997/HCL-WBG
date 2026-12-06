"use client";

import { useId, useState, type FormEvent } from "react";
import { ArrowRight, FileText, Info, Sparkles } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { BRIEFING_MAX_LENGTH, validateBriefing } from "@/lib/validation/schemas";

interface BriefingFormProps {
  briefing: string;
  onBriefingChange: (value: string) => void;
  onLoadExample: () => void;
  onAnalyze: () => void;
  /** Disables editing while an analysis is running. */
  isAnalyzing: boolean;
  /** True when priorities already exist for the current briefing. */
  hasCurrentAnalysis: boolean;
  onContinue: () => void;
}

export function BriefingForm({
  briefing,
  onBriefingChange,
  onLoadExample,
  onAnalyze,
  isAnalyzing,
  hasCurrentAnalysis,
  onContinue,
}: BriefingFormProps) {
  const textareaId = useId();
  const hintId = useId();
  const errorId = useId();
  const counterId = useId();
  const [error, setError] = useState<string | null>(null);

  const length = briefing.length;
  const isOverLimit = length > BRIEFING_MAX_LENGTH;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validateBriefing(briefing);
    setError(validationError);
    if (validationError) {
      document.getElementById(textareaId)?.focus();
      return;
    }
    onAnalyze();
  };

  const handleChange = (value: string) => {
    onBriefingChange(value);
    // Clear the error as soon as the input becomes valid again.
    if (error && !validateBriefing(value)) setError(null);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label htmlFor={textareaId} className="text-sm font-medium">
            Regional briefing
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onLoadExample();
              setError(null);
            }}
            disabled={isAnalyzing}
          >
            <FileText aria-hidden="true" />
            Load example
          </Button>
        </div>

        <Textarea
          id={textareaId}
          value={briefing}
          onChange={(e) => handleChange(e.target.value)}
          readOnly={isAnalyzing}
          aria-readonly={isAnalyzing || undefined}
          aria-invalid={Boolean(error) || isOverLimit || undefined}
          aria-describedby={cn(hintId, counterId, error && errorId)}
          placeholder="Describe the country or region: key challenges, constraints, stakeholders and what decision-makers need…"
          rows={8}
          className={cn(
            "field-sizing-fixed min-h-48 resize-y bg-card px-3.5 py-3 text-[0.9375rem] leading-relaxed shadow-xs md:text-[0.9375rem]",
            isAnalyzing && "cursor-not-allowed text-muted-foreground",
          )}
        />

        <div className="flex items-start justify-between gap-4 text-xs">
          <p id={hintId} className="text-muted-foreground">
            Include challenges, constraints (e.g. funding) and the time horizon.
          </p>
          <p
            id={counterId}
            className={cn(
              "shrink-0 tabular-nums",
              isOverLimit ? "font-medium text-destructive" : "text-muted-foreground",
            )}
          >
            {length.toLocaleString("en-US")} / {BRIEFING_MAX_LENGTH.toLocaleString("en-US")}
            <span className="sr-only"> characters</span>
          </p>
        </div>

        {error ? (
          <p id={errorId} role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>

      {hasCurrentAnalysis ? (
        <Alert className="border-primary/20 bg-accent/50">
          <Info aria-hidden="true" className="text-primary" />
          <AlertDescription className="text-foreground/80">
            Priorities already exist for this briefing. Editing the briefing will discard them
            and any generated recommendations.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {hasCurrentAnalysis ? (
          <Button type="button" variant="outline" size="lg" className="px-4" onClick={onContinue}>
            Continue to priorities
            <ArrowRight aria-hidden="true" />
          </Button>
        ) : null}
        <Button
          type="submit"
          size="lg"
          className="px-4"
          disabled={isAnalyzing}
          variant={hasCurrentAnalysis ? "secondary" : "default"}
        >
          <Sparkles aria-hidden="true" />
          {hasCurrentAnalysis ? "Re-analyze briefing" : "Analyze briefing"}
        </Button>
      </div>
    </form>
  );
}
