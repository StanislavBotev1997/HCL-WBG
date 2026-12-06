"use client";

import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PRIORITY_MAX_LENGTH } from "@/lib/validation/schemas";

interface AddPriorityFormProps {
  onAdd: (text: string) => void;
  onClose: () => void;
}

export function AddPriorityForm({ onAdd, onClose }: AddPriorityFormProps) {
  const inputId = useId();
  const errorId = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = text.trim();
    if (!value) {
      setError("Enter a priority before adding it.");
      return;
    }
    if (value.length > PRIORITY_MAX_LENGTH) {
      setError(`Keep priorities under ${PRIORITY_MAX_LENGTH} characters.`);
      return;
    }
    onAdd(value);
    setText("");
    setError(null);
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      className="rounded-xl border border-dashed border-primary/40 bg-accent/30 p-4"
    >
      <label htmlFor={inputId} className="text-sm font-medium">
        New priority
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <Input
          id={inputId}
          autoFocus
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={onKeyDown}
          placeholder="e.g. Improve access to vocational training in rural areas"
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? errorId : undefined}
          className="h-9 bg-card"
        />
        <div className="flex gap-2">
          <Button type="submit" size="lg">
            <Plus aria-hidden="true" />
            Add
          </Button>
          <Button type="button" variant="ghost" size="lg" onClick={onClose}>
            <X aria-hidden="true" />
            Cancel
          </Button>
        </div>
      </div>
      {error ? (
        <p id={errorId} role="alert" className="mt-2 text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}
