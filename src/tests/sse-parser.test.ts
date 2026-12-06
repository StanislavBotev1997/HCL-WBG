import { describe, expect, it } from "vitest";
import { SSEParser, type SSEMessage } from "@/lib/streaming/sse-parser";
import { fragment, sse } from "./helpers/sse";

function parseAll(chunks: string[]): SSEMessage[] {
  const messages: SSEMessage[] = [];
  const parser = new SSEParser((m) => messages.push(m));
  for (const chunk of chunks) parser.feed(chunk);
  parser.end();
  return messages;
}

const STREAM =
  sse("run-1", 1, "step.started", { stepId: "analyze", label: "Analyzing" }) +
  sse("run-1", 2, "step.completed", { stepId: "analyze", summary: "Done" }) +
  sse("run-1", 3, "run.completed");

describe("SSEParser", () => {
  it("reassembles events split across chunks at every possible boundary", () => {
    const expected = parseAll([STREAM]);
    expect(expected).toHaveLength(3);

    for (const size of [1, 2, 3, 7, 13, 50]) {
      expect(parseAll(fragment(STREAM, size))).toEqual(expected);
    }
  });

  it("splits a field name, the colon and the JSON payload across chunks", () => {
    const messages = parseAll(["eve", "nt: message.de", "lta\nda", "ta: {\"a\":", "1}\n", "\n"]);
    expect(messages).toEqual([{ event: "message.delta", data: '{"a":1}' }]);
  });

  it("dispatches multiple events contained in a single chunk, in order", () => {
    const messages = parseAll([STREAM]);
    expect(messages.map((m) => JSON.parse(m.data).type)).toEqual([
      "step.started",
      "step.completed",
      "run.completed",
    ]);
    expect(messages.map((m) => JSON.parse(m.data).seq)).toEqual([1, 2, 3]);
    expect(JSON.parse(messages[0].data)).toEqual({
      runId: "run-1",
      seq: 1,
      type: "step.started",
      payload: { stepId: "analyze", label: "Analyzing" },
    });
  });

  it("parses the exact example line from the assignment contract", () => {
    const line =
      'data: {"runId":"r1","seq":1,"type":"response.delta","payload":{"text":"Suggested priorities"}}\n\n';
    const [message] = parseAll([line]);
    expect(JSON.parse(message.data)).toEqual({
      runId: "r1",
      seq: 1,
      type: "response.delta",
      payload: { text: "Suggested priorities" },
    });
  });

  it("handles CRLF line endings, including a CR/LF pair split across chunks", () => {
    const messages = parseAll(["data: one\r", "\n\r", "\ndata: two\r\n\r\n"]);
    expect(messages.map((m) => m.data)).toEqual(["one", "two"]);
  });

  it("handles bare CR line endings", () => {
    expect(parseAll(["data: a\r\rdata: b\r\r"]).map((m) => m.data)).toEqual(["a", "b"]);
  });

  it("joins multi-line data with newlines and strips only one leading space", () => {
    const [message] = parseAll(["data:  indented\ndata:second\n\n"]);
    expect(message.data).toBe(" indented\nsecond");
  });

  it("ignores comments, unknown fields and events without data", () => {
    const messages = parseAll([": keep-alive\n\nfoo: bar\nevent: empty\n\ndata: real\n\n"]);
    expect(messages).toEqual([{ event: "message", data: "real" }]);
  });

  it("does not leak the event type of a data-less event into the next event", () => {
    const [message] = parseAll(["event: ghost\n\ndata: x\n\n"]);
    expect(message.event).toBe("message");
  });

  it("strips a leading byte order mark", () => {
    expect(parseAll(["﻿data: x\n\n"])).toEqual([{ event: "message", data: "x" }]);
  });

  it("discards an unterminated event at end of stream", () => {
    const messages = parseAll(["data: complete\n\ndata: partial"]);
    expect(messages.map((m) => m.data)).toEqual(["complete"]);
  });

  it("keeps unicode text intact", () => {
    const [message] = parseAll(["data: Solana – café 🌊\n\n"]);
    expect(message.data).toBe("Solana – café 🌊");
  });

  it("parses retry values and ignores invalid ones", () => {
    const messages = parseAll(["retry: 3000\ndata: a\n\nretry: soon\ndata: b\n\n"]);
    expect(messages[0].retry).toBe(3000);
    expect(messages[1].retry).toBe(3000);
  });
});
