/**
 * Domain types shared by the client and the API routes.
 *
 * Wire-level shapes (requests and SSE events) are defined once as Zod schemas
 * in `@/lib/validation/schemas` and re-exported here as inferred types, so the
 * runtime validation and the static types can never drift apart.
 */
export type {
  AnalyzeEvent,
  AnalyzeRequest,
  ConversationMessage,
  GenerateEvent,
  GenerateRequest,
  Priority,
  ReferenceTopic,
} from "@/lib/validation/schemas";

import type { Priority } from "@/lib/validation/schemas";

/** The three sequential stages of the workflow. */
export type Stage = "briefing" | "priorities" | "recommendations";

export const STAGES: readonly Stage[] = [
  "briefing",
  "priorities",
  "recommendations",
] as const;

/** A priority as edited in the UI: the wire shape plus an approval flag. */
export interface EditablePriority extends Priority {
  approved: boolean;
}

/** Steps shown in the analysis progress panel. */
export type AnalysisStepId = "analyze" | "references" | "prioritize";

export type StepStatus = "pending" | "running" | "complete";

/** Progress of one analysis step; label/summary come from the server events. */
export interface AnalysisStep {
  status: StepStatus;
  label?: string;
  summary?: string;
}

/** A user-facing error and whether retrying the same request could help. */
export interface WorkflowError {
  message: string;
  retryable: boolean;
}

export type AnalysisStatus =
  | "idle"
  | "running"
  | "success"
  | "error"
  | "cancelled";

export type GenerationStatus =
  | "idle"
  | "streaming"
  | "success"
  | "error"
  | "cancelled";

export type MessageStatus = "streaming" | "complete" | "error" | "cancelled";

/** A message in the recommendations conversation, as held in client state. */
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: MessageStatus;
  /** The run that produced an assistant message (used to reject stale output). */
  runId?: string;
  /** The automatic first request is not displayed as a user bubble. */
  kind?: "initial-request" | "follow-up";
}
