"use client";

import { useCallback, useEffect, useMemo, useRef, type Dispatch } from "react";
import { API_ROUTES } from "@/lib/constants";
import { createRunId } from "@/lib/ids";
import { streamSSE } from "@/lib/streaming/sse-client";
import type { WorkflowAction } from "@/lib/workflow/reducer";
import { analyzeEventSchema, type AnalyzeEvent } from "@/lib/validation/schemas";

/**
 * Runs the /api/analyze stream and translates its events into workflow actions.
 *
 * Only one analysis is active at a time: starting a new one aborts the
 * previous request, and any late events from it are dropped (by the SSE
 * client's runId check, by `isCurrent()` here, and again by the reducer).
 */
export function useAnalysis(dispatch: Dispatch<WorkflowAction>) {
  const controllerRef = useRef<AbortController | null>(null);
  const activeRunRef = useRef<string | null>(null);

  // Abort any in-flight request on unmount; never dispatch afterwards.
  useEffect(
    () => () => {
      activeRunRef.current = null;
      controllerRef.current?.abort();
    },
    [],
  );

  const start = useCallback(
    async (briefing: string) => {
      controllerRef.current?.abort();

      const runId = createRunId();
      const controller = new AbortController();
      controllerRef.current = controller;
      activeRunRef.current = runId;
      const isCurrent = () => activeRunRef.current === runId;

      dispatch({ type: "analysis/started", runId });

      const outcome = await streamSSE<AnalyzeEvent>({
        url: API_ROUTES.analyze,
        body: { runId, briefing },
        runId,
        signal: controller.signal,
        parseEvent: (payload) => analyzeEventSchema.parse(payload),
        onEvent: (event) => {
          if (!isCurrent()) return;
          switch (event.type) {
            case "step.started":
              dispatch({
                type: "analysis/stepStarted",
                runId,
                step: event.payload.stepId,
                label: event.payload.label,
              });
              break;
            case "step.completed":
              dispatch({
                type: "analysis/stepCompleted",
                runId,
                step: event.payload.stepId,
                summary: event.payload.summary,
              });
              break;
            case "priorities.proposed":
              dispatch({
                type: "analysis/prioritiesProposed",
                runId,
                priorities: event.payload.priorities,
              });
              break;
          }
        },
      });

      if (controllerRef.current === controller) controllerRef.current = null;
      if (!isCurrent()) return; // superseded or unmounted
      activeRunRef.current = null;

      switch (outcome.status) {
        case "completed":
          dispatch({ type: "analysis/completed", runId });
          break;
        case "aborted":
          dispatch({ type: "analysis/cancelled", runId });
          break;
        case "error":
          dispatch({
            type: "analysis/failed",
            runId,
            error: { message: outcome.error.message, retryable: outcome.error.retryable },
          });
          break;
      }
    },
    [dispatch],
  );

  /** User-initiated cancellation: results in an `analysis/cancelled` state. */
  const cancel = useCallback(() => {
    controllerRef.current?.abort();
  }, []);

  /** Silently abandons the active run (e.g. on "start over"). */
  const discard = useCallback(() => {
    activeRunRef.current = null;
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, []);

  return useMemo(() => ({ start, cancel, discard }), [start, cancel, discard]);
}
