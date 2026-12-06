"use client";

import { useCallback, useEffect, useMemo, useRef, type Dispatch } from "react";
import { API_ROUTES } from "@/lib/constants";
import { createId, createRunId } from "@/lib/ids";
import { createDeltaBuffer, type DeltaBuffer } from "@/lib/streaming/delta-buffer";
import { streamSSE } from "@/lib/streaming/sse-client";
import type { WorkflowAction } from "@/lib/workflow/reducer";
import {
  generateEventSchema,
  type GenerateEvent,
  type GenerateRequest,
} from "@/lib/validation/schemas";
import type { ChatMessage } from "@/types";

export interface StartGenerationParams {
  mode: "initial" | "followUp" | "retry";
  /** The new user message (initial and follow-up modes). */
  userMessage?: ChatMessage;
  /** Request body without the runId, which is generated per attempt. */
  request: Omit<GenerateRequest, "runId">;
}

/**
 * Streams /api/generate into the workflow state.
 *
 * - Every attempt (including retries) gets a fresh runId.
 * - Deltas are batched per animation frame to limit re-renders.
 * - Output from a superseded run is discarded and never appended to a newer
 *   answer: the buffer is disposed and `isCurrent()` gates every dispatch.
 */
export function useGeneration(dispatch: Dispatch<WorkflowAction>) {
  const controllerRef = useRef<AbortController | null>(null);
  const activeRunRef = useRef<string | null>(null);
  const bufferRef = useRef<DeltaBuffer | null>(null);

  useEffect(
    () => () => {
      activeRunRef.current = null;
      bufferRef.current?.dispose();
      controllerRef.current?.abort();
    },
    [],
  );

  const start = useCallback(
    async ({ mode, userMessage, request }: StartGenerationParams) => {
      // Supersede any in-flight generation.
      activeRunRef.current = null;
      bufferRef.current?.dispose();
      controllerRef.current?.abort();

      const runId = createRunId();
      const controller = new AbortController();
      controllerRef.current = controller;
      activeRunRef.current = runId;
      const isCurrent = () => activeRunRef.current === runId;

      const buffer = createDeltaBuffer((text) => {
        if (isCurrent()) dispatch({ type: "generation/delta", runId, delta: text });
      });
      bufferRef.current = buffer;

      dispatch({
        type: "generation/started",
        runId,
        mode,
        userMessage,
        assistantMessageId: createId("msg"),
      });

      const outcome = await streamSSE<GenerateEvent>({
        url: API_ROUTES.generate,
        body: { ...request, runId },
        runId,
        signal: controller.signal,
        parseEvent: (payload) => generateEventSchema.parse(payload),
        onEvent: (event) => {
          if (isCurrent() && event.type === "response.delta") buffer.push(event.payload.text);
        },
      });

      if (controllerRef.current === controller) controllerRef.current = null;
      if (!isCurrent()) {
        buffer.dispose();
        return;
      }

      // Deliver any text still waiting for the next frame before finalising.
      buffer.flush();
      buffer.dispose();
      if (bufferRef.current === buffer) bufferRef.current = null;
      activeRunRef.current = null;

      switch (outcome.status) {
        case "completed":
          dispatch({ type: "generation/completed", runId });
          break;
        case "aborted":
          dispatch({ type: "generation/cancelled", runId });
          break;
        case "error":
          dispatch({
            type: "generation/failed",
            runId,
            error: { message: outcome.error.message, retryable: outcome.error.retryable },
          });
          break;
      }
    },
    [dispatch],
  );

  /** User-initiated stop: keeps the partial answer, marked as cancelled. */
  const stop = useCallback(() => {
    controllerRef.current?.abort();
  }, []);

  /** Silently abandons the active run without any state transition. */
  const discard = useCallback(() => {
    activeRunRef.current = null;
    bufferRef.current?.dispose();
    bufferRef.current = null;
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, []);

  return useMemo(() => ({ start, stop, discard }), [start, stop, discard]);
}
