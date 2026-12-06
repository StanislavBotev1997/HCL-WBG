import { z } from "zod";

/* -------------------------------------------------------------------------- */
/*                                   Limits                                   */
/* -------------------------------------------------------------------------- */

export const BRIEFING_MAX_LENGTH = 5000;
export const PRIORITY_MAX_LENGTH = 300;
export const MAX_PRIORITIES = 8;
export const MESSAGE_MAX_LENGTH = 20000;
export const MAX_MESSAGES = 40;
export const FOLLOW_UP_MAX_LENGTH = 2000;

/* -------------------------------------------------------------------------- */
/*                                 Primitives                                 */
/* -------------------------------------------------------------------------- */

/** Run ids are client-generated (UUIDs); keep them short and header-safe. */
export const runIdSchema = z
  .string()
  .min(8, "runId is too short")
  .max(64, "runId is too long")
  .regex(/^[A-Za-z0-9_-]+$/, "runId contains invalid characters");

export const briefingSchema = z
  .string()
  .trim()
  .min(1, "Please enter a briefing before starting the analysis.")
  .max(
    BRIEFING_MAX_LENGTH,
    `The briefing must be ${BRIEFING_MAX_LENGTH.toLocaleString("en-US")} characters or fewer.`,
  );

export const referenceTopicSchema = z.enum(["jobs", "transport", "flooding"]);
export type ReferenceTopic = z.infer<typeof referenceTopicSchema>;

export const prioritySchema = z.object({
  id: z.string().min(1).max(64),
  text: z
    .string()
    .trim()
    .min(1, "Priority text cannot be empty.")
    .max(PRIORITY_MAX_LENGTH),
});
export type Priority = z.infer<typeof prioritySchema>;

export const conversationMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(MESSAGE_MAX_LENGTH),
});
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;

/* -------------------------------------------------------------------------- */
/*                                  Requests                                  */
/* -------------------------------------------------------------------------- */

export const analyzeRequestSchema = z.object({
  runId: runIdSchema,
  briefing: briefingSchema,
});
export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>;

export const generateRequestSchema = z.object({
  runId: runIdSchema,
  briefing: briefingSchema,
  priorities: z
    .array(prioritySchema)
    .min(1, "At least one approved priority is required.")
    .max(MAX_PRIORITIES),
  messages: z
    .array(conversationMessageSchema)
    .min(1, "At least one message is required.")
    .max(MAX_MESSAGES)
    .refine((messages) => messages.at(-1)?.role === "user", {
      message: "The last message must come from the user.",
    }),
});
export type GenerateRequest = z.infer<typeof generateRequestSchema>;

/* -------------------------------------------------------------------------- */
/*                                 SSE events                                 */
/* -------------------------------------------------------------------------- */
/*
 * Wire format (from the assignment contract): each event is a single
 *   data: {"runId":"r1","seq":1,"type":"response.delta","payload":{"text":"…"}}
 * line followed by a blank line. `runId` lets the client reject events from
 * superseded requests; `seq` (1, 2, 3, …) lets it detect duplicates and gaps.
 */

const envelope = {
  runId: z.string(),
  seq: z.number().int().positive(),
};

export const runFailedPayloadSchema = z.object({
  code: z.string(),
  message: z.string(),
  retryable: z.boolean(),
});
export type RunFailedPayload = z.infer<typeof runFailedPayloadSchema>;

const runFailedEvent = z.object({
  ...envelope,
  type: z.literal("run.failed"),
  payload: runFailedPayloadSchema,
});

const runCompletedEvent = z.object({
  ...envelope,
  type: z.literal("run.completed"),
  payload: z.object({}),
});

export const analysisStepIdSchema = z.enum(["analyze", "references"]);
export type AnalysisServerStepId = z.infer<typeof analysisStepIdSchema>;

export const analyzeEventSchema = z.discriminatedUnion("type", [
  z.object({
    ...envelope,
    type: z.literal("step.started"),
    payload: z.object({ stepId: analysisStepIdSchema, label: z.string() }),
  }),
  z.object({
    ...envelope,
    type: z.literal("step.completed"),
    payload: z.object({ stepId: analysisStepIdSchema, summary: z.string() }),
  }),
  z.object({
    ...envelope,
    type: z.literal("priorities.proposed"),
    payload: z.object({ priorities: z.array(prioritySchema) }),
  }),
  runCompletedEvent,
  runFailedEvent,
]);
export type AnalyzeEvent = z.infer<typeof analyzeEventSchema>;

export const generateEventSchema = z.discriminatedUnion("type", [
  z.object({
    ...envelope,
    type: z.literal("response.delta"),
    payload: z.object({ text: z.string() }),
  }),
  runCompletedEvent,
  runFailedEvent,
]);
export type GenerateEvent = z.infer<typeof generateEventSchema>;

/** Shape of JSON error bodies returned before a stream is opened. */
export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    retryable: z.boolean().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;

/** Returns the first human-readable validation message, if any. */
export function validateBriefing(value: string): string | null {
  const result = briefingSchema.safeParse(value);
  return result.success ? null : (result.error.issues[0]?.message ?? "Invalid briefing.");
}
