import { describe, expect, it } from "vitest";
import {
  initialWorkflowState,
  toConversationPayload,
  workflowReducer,
  type WorkflowAction,
  type WorkflowState,
} from "@/lib/workflow/reducer";
import type { ChatMessage } from "@/types";

const reduce = (state: WorkflowState, ...actions: WorkflowAction[]) =>
  actions.reduce(workflowReducer, state);

const userMessage = (content = "Generate recommendations"): ChatMessage => ({
  id: `u-${content}`,
  role: "user",
  content,
  status: "complete",
});

/** A state that has finished analysis and is on the priorities stage. */
function analysedState(): WorkflowState {
  return reduce(
    { ...initialWorkflowState, briefing: "Coastal region with flooding" },
    { type: "analysis/started", runId: "a1" },
    { type: "analysis/stepStarted", runId: "a1", step: "analyze", label: "Analyzing" },
    { type: "analysis/stepCompleted", runId: "a1", step: "analyze", summary: "1 theme" },
    { type: "analysis/stepStarted", runId: "a1", step: "references", label: "Checking" },
    { type: "analysis/stepCompleted", runId: "a1", step: "references", summary: "1 note" },
    {
      type: "analysis/prioritiesProposed",
      runId: "a1",
      priorities: [
        { id: "p1", text: "Drainage" },
        { id: "p2", text: "Roads" },
      ],
    },
    { type: "analysis/completed", runId: "a1" },
  );
}

function generatingState(runId = "g1"): WorkflowState {
  return reduce(
    analysedState(),
    { type: "priority/allApproved" },
    {
      type: "generation/started",
      runId,
      mode: "initial",
      userMessage: userMessage(),
      assistantMessageId: `m-${runId}`,
    },
  );
}

describe("workflowReducer – analysis", () => {
  it("moves to the priorities stage with unapproved suggestions", () => {
    const state = analysedState();
    expect(state.stage).toBe("priorities");
    expect(state.analysis.status).toBe("success");
    expect(state.analyzedBriefing).toBe("Coastal region with flooding");
    expect(state.priorities.map((p) => p.approved)).toEqual([false, false]);
    expect(state.analysis.steps.references).toEqual({
      status: "complete",
      label: "Checking",
      summary: "1 note",
    });
  });

  it("ignores events from a superseded analysis run", () => {
    const state = reduce(
      { ...initialWorkflowState, briefing: "x" },
      { type: "analysis/started", runId: "old" },
      { type: "analysis/started", runId: "new" },
      { type: "analysis/prioritiesProposed", runId: "old", priorities: [{ id: "p", text: "stale" }] },
      { type: "analysis/completed", runId: "old" },
    );
    expect(state.analysis).toMatchObject({ status: "running", runId: "new" });
    expect(state.priorities).toEqual([]);
    expect(state.stage).toBe("briefing");
  });

  it("fails instead of advancing when no priorities were proposed", () => {
    const state = reduce(
      { ...initialWorkflowState, briefing: "x" },
      { type: "analysis/started", runId: "a" },
      { type: "analysis/completed", runId: "a" },
    );
    expect(state.analysis.status).toBe("error");
    expect(state.stage).toBe("briefing");
  });

  it("records cancellation without losing the briefing", () => {
    const state = reduce(
      { ...initialWorkflowState, briefing: "keep me" },
      { type: "analysis/started", runId: "a" },
      { type: "analysis/cancelled", runId: "a" },
    );
    expect(state.analysis.status).toBe("cancelled");
    expect(state.briefing).toBe("keep me");
  });
});

describe("workflowReducer – briefing invalidation", () => {
  it("discards priorities and recommendations when an analysed briefing changes", () => {
    const state = reduce(
      generatingState(),
      { type: "generation/delta", runId: "g1", delta: "Hello" },
      { type: "generation/completed", runId: "g1" },
      { type: "briefing/changed", briefing: "A different region" },
    );
    expect(state.priorities).toEqual([]);
    expect(state.messages).toEqual([]);
    expect(state.analyzedBriefing).toBeNull();
    expect(state.analysis.status).toBe("idle");
    expect(state.generation.status).toBe("idle");
  });

  it("keeps everything when the briefing has not been analysed yet", () => {
    const state = reduce(initialWorkflowState, { type: "briefing/changed", briefing: "draft" });
    expect(state.briefing).toBe("draft");
  });
});

describe("workflowReducer – priorities", () => {
  it("edits a priority's text (trimmed) and ignores empty edits", () => {
    let state = reduce(analysedState(), { type: "priority/updated", id: "p1", text: "  Better drainage  " });
    expect(state.priorities[0].text).toBe("Better drainage");

    state = reduce(state, { type: "priority/updated", id: "p1", text: "   " });
    expect(state.priorities[0].text).toBe("Better drainage");
  });

  it("removes and adds priorities; added priorities are approved", () => {
    const state = reduce(
      analysedState(),
      { type: "priority/removed", id: "p1" },
      { type: "priority/added", priority: { id: "p3", text: "Skills pilots" } },
    );
    expect(state.priorities.map((p) => [p.id, p.approved])).toEqual([
      ["p2", false],
      ["p3", true],
    ]);
  });

  it("toggles approval", () => {
    const state = reduce(analysedState(), { type: "priority/toggled", id: "p2" });
    expect(state.priorities.find((p) => p.id === "p2")?.approved).toBe(true);
  });

  it("invalidates recommendations when approved priorities change", () => {
    const done = reduce(
      generatingState(),
      { type: "generation/delta", runId: "g1", delta: "Answer" },
      { type: "generation/completed", runId: "g1" },
    );
    expect(done.messages).toHaveLength(2);

    const edited = reduce(done, { type: "priority/updated", id: "p1", text: "Changed" });
    expect(edited.messages).toEqual([]);
    expect(edited.generation.status).toBe("idle");
  });
});

describe("workflowReducer – generation", () => {
  it("appends deltas to the active run's assistant message", () => {
    const state = reduce(
      generatingState(),
      { type: "generation/delta", runId: "g1", delta: "## Executive" },
      { type: "generation/delta", runId: "g1", delta: " Summary" },
    );
    expect(state.stage).toBe("recommendations");
    expect(state.messages.at(-1)).toMatchObject({
      role: "assistant",
      content: "## Executive Summary",
      status: "streaming",
    });
  });

  it("never appends output from an old run to a newer generation", () => {
    const state = reduce(
      generatingState("g1"),
      { type: "generation/delta", runId: "g1", delta: "old " },
      { type: "generation/failed", runId: "g1", error: { message: "boom", retryable: true } },
      // Retry starts a new run...
      { type: "generation/started", runId: "g2", mode: "retry", assistantMessageId: "m-g2" },
      // ...and a late event from the old run arrives.
      { type: "generation/delta", runId: "g1", delta: "LATE" },
      { type: "generation/delta", runId: "g2", delta: "new" },
      { type: "generation/completed", runId: "g1" },
    );

    const assistants = state.messages.filter((m) => m.role === "assistant");
    expect(assistants).toHaveLength(1);
    expect(assistants[0]).toMatchObject({ runId: "g2", content: "new", status: "streaming" });
    expect(state.generation).toMatchObject({ runId: "g2", status: "streaming" });
  });

  it("retry keeps the user question and replaces the failed answer", () => {
    const state = reduce(
      generatingState("g1"),
      { type: "generation/failed", runId: "g1", error: { message: "Network", retryable: true } },
      { type: "generation/started", runId: "g2", mode: "retry", assistantMessageId: "m-g2" },
    );
    expect(state.messages.map((m) => [m.role, m.status])).toEqual([
      ["user", "complete"],
      ["assistant", "streaming"],
    ]);
  });

  it("treats an empty successful response as a failure", () => {
    const state = reduce(generatingState(), { type: "generation/completed", runId: "g1" });
    expect(state.generation.status).toBe("error");
    expect(state.generation.error).toEqual({ message: expect.stringMatching(/empty/i), retryable: true });
    expect(state.messages.at(-1)?.status).toBe("error");
  });

  it("keeps partial output marked as cancelled when stopped", () => {
    const state = reduce(
      generatingState(),
      { type: "generation/delta", runId: "g1", delta: "Partial" },
      { type: "generation/cancelled", runId: "g1" },
    );
    expect(state.generation.status).toBe("cancelled");
    expect(state.messages.at(-1)).toMatchObject({ content: "Partial", status: "cancelled" });
  });

  it("appends follow-up turns to the conversation history", () => {
    const state = reduce(
      generatingState(),
      { type: "generation/delta", runId: "g1", delta: "Plan" },
      { type: "generation/completed", runId: "g1" },
      {
        type: "generation/started",
        runId: "g2",
        mode: "followUp",
        userMessage: userMessage("What about costs?"),
        assistantMessageId: "m-g2",
      },
    );
    expect(state.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });
});

describe("toConversationPayload", () => {
  it("excludes failed, cancelled and empty assistant messages", () => {
    const payload = toConversationPayload([
      userMessage("Q1"),
      { id: "a1", role: "assistant", content: "A1", status: "complete" },
      userMessage("Q2"),
      { id: "a2", role: "assistant", content: "partial", status: "cancelled" },
      userMessage("Q3"),
      { id: "a3", role: "assistant", content: "", status: "error" },
    ]);
    expect(payload).toEqual([
      { role: "user", content: "Q1" },
      { role: "assistant", content: "A1" },
      { role: "user", content: "Q2" },
      { role: "user", content: "Q3" },
    ]);
  });
});
