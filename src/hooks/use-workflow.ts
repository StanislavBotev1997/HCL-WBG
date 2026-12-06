"use client";

import { useEffect, useMemo, useReducer, useRef } from "react";
import { SAMPLE_BRIEFING } from "@/data/sample-briefing";
import { INITIAL_REQUEST_MESSAGE } from "@/lib/constants";
import { createId } from "@/lib/ids";
import {
  initialWorkflowState,
  selectApprovedPriorities,
  toConversationPayload,
  workflowReducer,
  type WorkflowState,
} from "@/lib/workflow/reducer";
import type { ChatMessage, Stage } from "@/types";
import { useAnalysis } from "./use-analysis";
import { useGeneration } from "./use-generation";

export type WorkflowActions = ReturnType<typeof useWorkflow>["actions"];

/**
 * Composes the reducer with the analysis and generation hooks and exposes a
 * small, stable set of actions to the UI.
 */
export function useWorkflow(initialState: WorkflowState = initialWorkflowState) {
  const [state, dispatch] = useReducer(workflowReducer, initialState);
  const analysis = useAnalysis(dispatch);
  const generation = useGeneration(dispatch);

  // Actions read the latest state through a ref so they can stay referentially
  // stable (memoised children don't re-render on every streamed token).
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const actions = useMemo(() => {
    const requestBase = (s: WorkflowState) => ({
      briefing: (s.analyzedBriefing ?? s.briefing).trim(),
      priorities: selectApprovedPriorities(s).map(({ id, text }) => ({ id, text })),
    });

    return {
      setBriefing: (briefing: string) => dispatch({ type: "briefing/changed", briefing }),
      loadExample: () => dispatch({ type: "briefing/changed", briefing: SAMPLE_BRIEFING }),

      analyze: () => {
        generation.discard();
        void analysis.start(stateRef.current.briefing.trim());
      },
      cancelAnalysis: () => analysis.cancel(),

      goTo: (stage: Stage) => {
        // Leaving the recommendations while streaming stops the generation.
        if (stage !== "recommendations" && stateRef.current.generation.status === "streaming") {
          generation.stop();
        }
        dispatch({ type: "stage/navigated", stage });
      },

      updatePriority: (id: string, text: string) =>
        dispatch({ type: "priority/updated", id, text }),
      removePriority: (id: string) => dispatch({ type: "priority/removed", id }),
      togglePriority: (id: string) => dispatch({ type: "priority/toggled", id }),
      approveAllPriorities: () => dispatch({ type: "priority/allApproved" }),
      addPriority: (text: string) =>
        dispatch({ type: "priority/added", priority: { id: createId("priority"), text } }),

      generate: () => {
        const s = stateRef.current;
        if (selectApprovedPriorities(s).length === 0) return;
        const userMessage: ChatMessage = {
          id: createId("msg"),
          role: "user",
          content: INITIAL_REQUEST_MESSAGE,
          status: "complete",
          kind: "initial-request",
        };
        void generation.start({
          mode: "initial",
          userMessage,
          request: { ...requestBase(s), messages: toConversationPayload([userMessage]) },
        });
      },

      askFollowUp: (question: string) => {
        const s = stateRef.current;
        const content = question.trim();
        if (!content || s.generation.status === "streaming") return;
        const userMessage: ChatMessage = {
          id: createId("msg"),
          role: "user",
          content,
          status: "complete",
          kind: "follow-up",
        };
        void generation.start({
          mode: "followUp",
          userMessage,
          request: {
            ...requestBase(s),
            messages: toConversationPayload([...s.messages, userMessage]),
          },
        });
      },

      retry: () => {
        const s = stateRef.current;
        const history =
          s.messages.at(-1)?.role === "assistant" ? s.messages.slice(0, -1) : s.messages;
        if (history.length === 0) return;
        void generation.start({
          mode: "retry",
          request: { ...requestBase(s), messages: toConversationPayload(history) },
        });
      },

      stopGeneration: () => generation.stop(),

      startOver: () => {
        analysis.discard();
        generation.discard();
        dispatch({ type: "workflow/reset" });
      },
    };
  }, [analysis, generation]);

  return { state, actions };
}
