import { describe, expect, it, vi } from "vitest";
import {
  derivePriorities,
  rankTopics,
  summarizeBriefing,
  summarizeReferences,
} from "@/lib/analysis/derive-priorities";
import { createDeltaBuffer } from "@/lib/streaming/delta-buffer";
import { SAMPLE_BRIEFING } from "@/data/sample-briefing";
import {
  BRIEFING_MAX_LENGTH,
  generateRequestSchema,
  validateBriefing,
} from "@/lib/validation/schemas";

describe("briefing validation", () => {
  it("rejects empty and whitespace-only briefings", () => {
    expect(validateBriefing("")).toMatch(/enter a briefing/i);
    expect(validateBriefing("   \n\t ")).toMatch(/enter a briefing/i);
  });

  it("rejects briefings over the maximum length", () => {
    expect(validateBriefing("a".repeat(BRIEFING_MAX_LENGTH + 1))).toMatch(/or fewer/);
  });

  it("accepts the sample briefing", () => {
    expect(validateBriefing(SAMPLE_BRIEFING)).toBeNull();
  });
});

describe("generate request schema", () => {
  const valid = {
    runId: "run_12345678",
    briefing: "Briefing",
    priorities: [{ id: "priority-1", text: "Priority" }],
    messages: [{ role: "user", content: "Generate recommendations" }],
  };

  it("accepts a valid request", () => {
    expect(generateRequestSchema.safeParse(valid).success).toBe(true);
  });

  it("requires at least one priority", () => {
    expect(generateRequestSchema.safeParse({ ...valid, priorities: [] }).success).toBe(false);
  });

  it("requires the last message to come from the user", () => {
    const result = generateRequestSchema.safeParse({
      ...valid,
      messages: [...valid.messages, { role: "assistant", content: "Done" }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects malformed run ids", () => {
    expect(generateRequestSchema.safeParse({ ...valid, runId: "bad id!" }).success).toBe(false);
  });
});

describe("derivePriorities (mock analysis)", () => {
  it("returns three priorities grounded in the reference notes for the sample briefing", () => {
    expect(new Set(rankTopics(SAMPLE_BRIEFING))).toEqual(new Set(["jobs", "transport", "flooding"]));

    const priorities = derivePriorities(SAMPLE_BRIEFING);
    expect(priorities).toHaveLength(3);
    expect(priorities.map((p) => p.id)).toEqual(["priority-1", "priority-2", "priority-3"]);
    // Contract shape: exactly { id, text }.
    expect(priorities.every((p) => Object.keys(p).sort().join() === "id,text")).toBe(true);
    expect(priorities.map((p) => p.text).join(" ")).toMatch(/apprenticeship/i);

    expect(summarizeBriefing(SAMPLE_BRIEFING)).toMatch(/^Identified 3 themes/);
    expect(summarizeReferences(SAMPLE_BRIEFING)).toMatch(/^Matched 3 of 3 reference notes/);
  });

  it("ranks the most-discussed topic first and fills up with general priorities", () => {
    const priorities = derivePriorities(
      "Repeated flooding and storm damage; drainage channels are blocked every rainfall season.",
    );
    expect(rankTopics("Repeated flooding and storm damage; drainage channels are blocked every rainfall season.")).toEqual(["flooding"]);
    expect(priorities).toHaveLength(3);
    expect(priorities[0].text).toMatch(/drainage/i);
    expect(priorities[1].text).toMatch(/delivery capacity/i);
  });
});

describe("createDeltaBuffer", () => {
  it("coalesces deltas into one flush per frame and supports synchronous flush", () => {
    const callbacks: Array<() => void> = [];
    const onFlush = vi.fn();
    const buffer = createDeltaBuffer(onFlush, {
      request: (cb) => callbacks.push(cb),
      cancel: () => undefined,
    });

    buffer.push("a");
    buffer.push("b");
    buffer.push("c");
    expect(callbacks).toHaveLength(1);
    expect(onFlush).not.toHaveBeenCalled();

    callbacks[0]();
    expect(onFlush).toHaveBeenCalledWith("abc");

    buffer.push("d");
    buffer.flush();
    expect(onFlush).toHaveBeenLastCalledWith("d");
  });

  it("drops buffered text after dispose", () => {
    const callbacks: Array<() => void> = [];
    const onFlush = vi.fn();
    const buffer = createDeltaBuffer(onFlush, {
      request: (cb) => callbacks.push(cb),
      cancel: () => undefined,
    });
    buffer.push("stale");
    buffer.dispose();
    callbacks[0]?.();
    buffer.flush();
    expect(onFlush).not.toHaveBeenCalled();
  });
});
