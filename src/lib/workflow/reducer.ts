import type {
  AnalysisStatus,
  AnalysisStep,
  AnalysisStepId,
  ChatMessage,
  EditablePriority,
  GenerationStatus,
  Priority,
  Stage,
  WorkflowError,
} from "@/types";

/**
 * Single source of truth for the workflow.
 *
 * Design notes:
 * - Approved priorities are *derived* (`priorities.filter(p => p.approved)`),
 *   not stored separately, to avoid duplicated state.
 * - Every async result carries the `runId` it belongs to. Results whose runId
 *   is not the active one are ignored here, as a last line of defence against
 *   stale output reaching the UI.
 * - The streamed AI response lives in the last assistant message; there is no
 *   separate "response" field to keep in sync.
 */

export interface AnalysisState {
  status: AnalysisStatus;
  runId: string | null;
  steps: Record<AnalysisStepId, AnalysisStep>;
  error: WorkflowError | null;
}

export interface GenerationState {
  status: GenerationStatus;
  runId: string | null;
  error: WorkflowError | null;
}

export interface WorkflowState {
  stage: Stage;
  briefing: string;
  /** The briefing text the current priorities were derived from. */
  analyzedBriefing: string | null;
  analysis: AnalysisState;
  priorities: EditablePriority[];
  generation: GenerationState;
  messages: ChatMessage[];
}

const initialSteps = (): Record<AnalysisStepId, AnalysisStep> => ({
  analyze: { status: "pending" },
  references: { status: "pending" },
  prioritize: { status: "pending" },
});

export const initialAnalysisState: AnalysisState = {
  status: "idle",
  runId: null,
  steps: initialSteps(),
  error: null,
};

export const initialGenerationState: GenerationState = {
  status: "idle",
  runId: null,
  error: null,
};

export const initialWorkflowState: WorkflowState = {
  stage: "briefing",
  briefing: "",
  analyzedBriefing: null,
  analysis: initialAnalysisState,
  priorities: [],
  generation: initialGenerationState,
  messages: [],
};

export type WorkflowAction =
  | { type: "briefing/changed"; briefing: string }
  | { type: "stage/navigated"; stage: Stage }
  | { type: "workflow/reset" }
  // Analysis
  | { type: "analysis/started"; runId: string }
  | { type: "analysis/stepStarted"; runId: string; step: "analyze" | "references"; label: string }
  | {
      type: "analysis/stepCompleted";
      runId: string;
      step: "analyze" | "references";
      summary: string;
    }
  | { type: "analysis/prioritiesProposed"; runId: string; priorities: Priority[] }
  | { type: "analysis/completed"; runId: string }
  | { type: "analysis/failed"; runId: string; error: WorkflowError }
  | { type: "analysis/cancelled"; runId: string }
  // Priorities
  | { type: "priority/updated"; id: string; text: string }
  | { type: "priority/removed"; id: string }
  | { type: "priority/added"; priority: Priority }
  | { type: "priority/toggled"; id: string }
  | { type: "priority/allApproved" }
  // Generation
  | {
      type: "generation/started";
      runId: string;
      /** initial: fresh conversation; followUp: append; retry: replace last answer. */
      mode: "initial" | "followUp" | "retry";
      userMessage?: ChatMessage;
      assistantMessageId: string;
    }
  | { type: "generation/delta"; runId: string; delta: string }
  | { type: "generation/completed"; runId: string }
  | { type: "generation/failed"; runId: string; error: WorkflowError }
  | { type: "generation/cancelled"; runId: string };

export function selectApprovedPriorities(state: WorkflowState): EditablePriority[] {
  return state.priorities.filter((p) => p.approved);
}

/** Whether a stage can currently be navigated to. */
export function canNavigateTo(state: WorkflowState, stage: Stage): boolean {
  switch (stage) {
    case "briefing":
      return true;
    case "priorities":
      return state.analysis.status === "success" && state.analyzedBriefing !== null;
    case "recommendations":
      return state.messages.length > 0;
  }
}

/** Clears everything derived from the briefing. */
function invalidateDerivedState(state: WorkflowState): WorkflowState {
  return {
    ...state,
    analyzedBriefing: null,
    analysis: initialAnalysisState,
    priorities: [],
    generation: initialGenerationState,
    messages: [],
  };
}

/** Clears generated recommendations (e.g. when approved priorities change). */
function invalidateGeneration(state: WorkflowState): WorkflowState {
  if (state.messages.length === 0 && state.generation.status === "idle") return state;
  return { ...state, generation: initialGenerationState, messages: [] };
}

function isActiveAnalysis(state: WorkflowState, runId: string): boolean {
  return state.analysis.status === "running" && state.analysis.runId === runId;
}

function isActiveGeneration(state: WorkflowState, runId: string): boolean {
  return state.generation.status === "streaming" && state.generation.runId === runId;
}

function updateStreamingMessage(
  state: WorkflowState,
  runId: string,
  update: (message: ChatMessage) => ChatMessage,
): ChatMessage[] {
  return state.messages.map((m) =>
    m.role === "assistant" && m.runId === runId ? update(m) : m,
  );
}

export function workflowReducer(
  state: WorkflowState,
  action: WorkflowAction,
): WorkflowState {
  switch (action.type) {
    /* ------------------------------- Briefing ------------------------------ */
    case "briefing/changed": {
      if (action.briefing === state.briefing) return state;
      const next = { ...state, briefing: action.briefing };
      // Any edit to an analysed briefing invalidates priorities and recommendations.
      // An edit during a running analysis also invalidates it (its result would be stale).
      if (
        state.analysis.status === "running" ||
        (state.analyzedBriefing !== null && action.briefing !== state.analyzedBriefing)
      ) {
        return invalidateDerivedState(next);
      }
      return next;
    }

    case "stage/navigated":
      if (!canNavigateTo(state, action.stage)) return state;
      return { ...state, stage: action.stage };

    case "workflow/reset":
      return initialWorkflowState;

    /* ------------------------------- Analysis ------------------------------ */
    case "analysis/started":
      return {
        ...invalidateDerivedState(state),
        stage: "briefing",
        analysis: {
          status: "running",
          runId: action.runId,
          steps: initialSteps(),
          error: null,
        },
      };

    case "analysis/stepStarted": {
      if (!isActiveAnalysis(state, action.runId)) return state;
      return {
        ...state,
        analysis: {
          ...state.analysis,
          steps: {
            ...state.analysis.steps,
            [action.step]: { status: "running", label: action.label },
          },
        },
      };
    }

    case "analysis/stepCompleted": {
      if (!isActiveAnalysis(state, action.runId)) return state;
      const steps = {
        ...state.analysis.steps,
        [action.step]: {
          ...state.analysis.steps[action.step],
          status: "complete" as const,
          summary: action.summary,
        },
      };
      // Once references are checked, the client-side "prepare priorities" step begins.
      if (action.step === "references") steps.prioritize = { status: "running" };
      return { ...state, analysis: { ...state.analysis, steps } };
    }

    case "analysis/prioritiesProposed": {
      if (!isActiveAnalysis(state, action.runId)) return state;
      return {
        ...state,
        // Suggestions start unapproved: the analyst must explicitly approve them.
        priorities: action.priorities.map((p) => ({ ...p, approved: false })),
        analysis: {
          ...state.analysis,
          steps: { ...state.analysis.steps, prioritize: { status: "complete" } },
        },
      };
    }

    case "analysis/completed": {
      if (!isActiveAnalysis(state, action.runId)) return state;
      if (state.priorities.length === 0) {
        return {
          ...state,
          analysis: {
            ...state.analysis,
            status: "error",
            error: {
              message: "The analysis finished without suggesting any priorities. Please try again.",
              retryable: true,
            },
          },
        };
      }
      return {
        ...state,
        stage: "priorities",
        analyzedBriefing: state.briefing,
        analysis: {
          ...state.analysis,
          status: "success",
          steps: {
            analyze: { ...state.analysis.steps.analyze, status: "complete" },
            references: { ...state.analysis.steps.references, status: "complete" },
            prioritize: { status: "complete" },
          },
        },
      };
    }

    case "analysis/failed":
      if (!isActiveAnalysis(state, action.runId)) return state;
      return {
        ...state,
        priorities: [],
        analysis: { ...state.analysis, status: "error", error: action.error },
      };

    case "analysis/cancelled":
      if (!isActiveAnalysis(state, action.runId)) return state;
      return {
        ...state,
        priorities: [],
        analysis: { ...initialAnalysisState, status: "cancelled", runId: action.runId },
      };

    /* ------------------------------ Priorities ----------------------------- */
    case "priority/updated": {
      const text = action.text.trim();
      const current = state.priorities.find((p) => p.id === action.id);
      if (!current || !text || current.text === text) return state;
      return invalidateGeneration({
        ...state,
        priorities: state.priorities.map((p) => (p.id === action.id ? { ...p, text } : p)),
      });
    }

    case "priority/removed":
      if (!state.priorities.some((p) => p.id === action.id)) return state;
      return invalidateGeneration({
        ...state,
        priorities: state.priorities.filter((p) => p.id !== action.id),
      });

    case "priority/added": {
      const text = action.priority.text.trim();
      if (!text) return state;
      return invalidateGeneration({
        ...state,
        priorities: [...state.priorities, { ...action.priority, text, approved: true }],
      });
    }

    case "priority/toggled":
      return invalidateGeneration({
        ...state,
        priorities: state.priorities.map((p) =>
          p.id === action.id ? { ...p, approved: !p.approved } : p,
        ),
      });

    case "priority/allApproved":
      if (state.priorities.every((p) => p.approved)) return state;
      return invalidateGeneration({
        ...state,
        priorities: state.priorities.map((p) => ({ ...p, approved: true })),
      });

    /* ------------------------------ Generation ----------------------------- */
    case "generation/started": {
      let messages: ChatMessage[];
      if (action.mode === "initial") {
        messages = action.userMessage ? [action.userMessage] : [];
      } else if (action.mode === "followUp") {
        messages = action.userMessage ? [...state.messages, action.userMessage] : state.messages;
      } else {
        // Retry: drop the failed/cancelled answer, keep the question that produced it.
        messages =
          state.messages.at(-1)?.role === "assistant"
            ? state.messages.slice(0, -1)
            : state.messages;
      }
      return {
        ...state,
        stage: "recommendations",
        generation: { status: "streaming", runId: action.runId, error: null },
        messages: [
          ...messages,
          {
            id: action.assistantMessageId,
            role: "assistant",
            content: "",
            status: "streaming",
            runId: action.runId,
          },
        ],
      };
    }

    case "generation/delta":
      if (!isActiveGeneration(state, action.runId) || action.delta.length === 0) return state;
      return {
        ...state,
        messages: updateStreamingMessage(state, action.runId, (m) => ({
          ...m,
          content: m.content + action.delta,
        })),
      };

    case "generation/completed": {
      if (!isActiveGeneration(state, action.runId)) return state;
      const answer = state.messages.find((m) => m.runId === action.runId);
      if (!answer || answer.content.trim().length === 0) {
        return workflowReducer(state, {
          type: "generation/failed",
          runId: action.runId,
          error: { message: "The AI returned an empty response. Please try again.", retryable: true },
        });
      }
      return {
        ...state,
        generation: { ...state.generation, status: "success" },
        messages: updateStreamingMessage(state, action.runId, (m) => ({
          ...m,
          status: "complete",
        })),
      };
    }

    case "generation/failed":
      if (!isActiveGeneration(state, action.runId)) return state;
      return {
        ...state,
        generation: { ...state.generation, status: "error", error: action.error },
        messages: updateStreamingMessage(state, action.runId, (m) => ({
          ...m,
          status: "error",
        })),
      };

    case "generation/cancelled":
      if (!isActiveGeneration(state, action.runId)) return state;
      return {
        ...state,
        generation: { ...state.generation, status: "cancelled" },
        messages: updateStreamingMessage(state, action.runId, (m) => ({
          ...m,
          status: "cancelled",
        })),
      };

    default:
      return state;
  }
}

/**
 * Messages sent to the API: completed turns only. Failed, cancelled or empty
 * assistant messages are excluded so the model never sees partial output.
 */
export function toConversationPayload(messages: ChatMessage[]) {
  return messages
    .filter((m) => m.role === "user" || (m.status === "complete" && m.content.trim()))
    .map((m) => ({ role: m.role, content: m.content }));
}
