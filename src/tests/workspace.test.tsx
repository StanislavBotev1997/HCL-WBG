import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "@/components/workspace";
import { derivePriorities } from "@/lib/analysis/derive-priorities";
import { SAMPLE_BRIEFING } from "@/data/sample-briefing";
import { createFetchMock, mockStream, sse, type RecordedRequest } from "./helpers/sse";

/* ------------------------------ Mock backend ------------------------------ */

function analyzeStream(request: RecordedRequest) {
  const runId = String(request.body.runId);
  return mockStream(
    [
      sse(runId, 1, "step.started", { stepId: "analyze", label: "Analyzing regional briefing" }),
      sse(runId, 2, "step.completed", { stepId: "analyze", summary: "Identified 3 themes." }),
      sse(runId, 3, "step.started", { stepId: "references", label: "Checking reference notes" }),
      sse(runId, 4, "step.completed", { stepId: "references", summary: "Matched 3 of 3 notes." }),
      sse(runId, 5, "priorities.proposed", { priorities: derivePriorities(SAMPLE_BRIEFING) }),
      sse(runId, 6, "run.completed"),
    ],
    request.signal,
  );
}

function generateStream(request: RecordedRequest, deltas: string[]) {
  const runId = String(request.body.runId);
  return mockStream(
    [
      ...deltas.map((text, i) => sse(runId, i + 1, "response.delta", { text })),
      sse(runId, deltas.length + 1, "run.completed"),
    ],
    request.signal,
  );
}

const RECOMMENDATIONS = [
  "## Executive Summary\n\nFocus on **low-cost** actions.\n\n",
  "## Recommended Actions\n\n- Pilot apprenticeships\n- Maintain rural roads\n\n",
  "See [guidance](https://example.org).",
];

/* --------------------------------- Helpers -------------------------------- */

async function reachPriorities(user: ReturnType<typeof userEvent.setup>) {
  render(<Workspace />);
  await user.click(screen.getByRole("button", { name: /load example/i }));
  await user.click(screen.getByRole("button", { name: /analyze briefing/i }));
  await screen.findByRole("heading", { name: /review suggested priorities/i });
}

async function approveAllAndGenerate(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /approve all/i }));
  await user.click(screen.getByRole("button", { name: /generate recommendations/i }));
}

let fetchMock: ReturnType<typeof createFetchMock>;

function installBackend(onGenerate: (request: RecordedRequest, attempt: number) => ReturnType<typeof mockStream> | Response) {
  let generateAttempts = 0;
  fetchMock = createFetchMock((request) => {
    if (request.url.endsWith("/api/analyze")) return analyzeStream(request);
    generateAttempts += 1;
    return onGenerate(request, generateAttempts);
  });
  vi.stubGlobal("fetch", fetchMock.fetchMock);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/* ---------------------------------- Tests --------------------------------- */

describe("Workspace – priorities review", () => {
  beforeEach(() => installBackend((request) => generateStream(request, RECOMMENDATIONS)));

  it("shows the server's step summaries while analysis is in progress", async () => {
    // Keep the stream open after the references step so the progress panel stays visible.
    fetchMock = createFetchMock((request) => {
      const runId = String(request.body.runId);
      return mockStream(
        [
          sse(runId, 1, "step.started", { stepId: "analyze", label: "Analyzing regional briefing" }),
          sse(runId, 2, "step.completed", { stepId: "analyze", summary: "Identified 3 themes." }),
          sse(runId, 3, "step.started", { stepId: "references", label: "Checking reference notes" }),
          sse(runId, 4, "step.completed", { stepId: "references", summary: "Matched 3 of 3 notes." }),
        ],
        request.signal,
        { keepOpen: true },
      );
    });
    vi.stubGlobal("fetch", fetchMock.fetchMock);
    const user = userEvent.setup();
    render(<Workspace />);
    await user.click(screen.getByRole("button", { name: /load example/i }));
    await user.click(screen.getByRole("button", { name: /analyze briefing/i }));

    expect(await screen.findByText("Matched 3 of 3 notes.")).toBeInTheDocument();
    expect(screen.getByText("Identified 3 themes.")).toBeInTheDocument();
    expect(screen.getByText("Preparing suggested priorities…")).toBeInTheDocument();
  });

  it("shows the three suggested priorities, unapproved, after analysis", async () => {
    const user = userEvent.setup();
    await reachPriorities(user);

    const list = screen.getByRole("list", { name: /suggested priorities/i });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getAllByRole("checkbox", { checked: false })).toHaveLength(3);
    expect(screen.getByRole("button", { name: /generate recommendations/i })).toBeDisabled();

    // The analyze request carried a runId and the briefing.
    expect(fetchMock.requests[0].body).toMatchObject({ briefing: SAMPLE_BRIEFING });
    expect(fetchMock.requests[0].body.runId).toMatch(/^run_/);
  });

  it("edits a priority", async () => {
    const user = userEvent.setup();
    await reachPriorities(user);

    await user.click(screen.getByRole("button", { name: "Edit priority 1" }));
    const input = screen.getByLabelText("Edit priority 1");
    await user.clear(input);
    await user.type(input, "Launch a youth skills partnership{Enter}");

    expect(screen.getByText("Launch a youth skills partnership")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit priority 1" })).toHaveFocus();
  });

  it("does not save an empty edit and cancels with Escape", async () => {
    const user = userEvent.setup();
    await reachPriorities(user);
    const original = derivePriorities(SAMPLE_BRIEFING)[0].text;

    await user.click(screen.getByRole("button", { name: "Edit priority 1" }));
    const input = screen.getByLabelText("Edit priority 1");
    await user.clear(input);
    await user.click(screen.getByRole("button", { name: /save/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/cannot be empty/i);

    await user.keyboard("{Escape}");
    expect(screen.getByText(original)).toBeInTheDocument();
  });

  it("removes a priority and adds a new (approved) one", async () => {
    const user = userEvent.setup();
    await reachPriorities(user);
    const list = screen.getByRole("list", { name: /suggested priorities/i });

    await user.click(screen.getByRole("button", { name: "Remove priority 2" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: /add priority/i }));
    await user.type(screen.getByLabelText(/new priority/i), "Community flood wardens{Enter}");

    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("Community flood wardens")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Approve priority 3" })).toHaveAttribute("aria-checked", "true");
    // One approved priority is enough to continue.
    expect(screen.getByRole("button", { name: /generate recommendations/i })).toBeEnabled();
  });

  it("sends only approved priorities to the generate endpoint", async () => {
    const user = userEvent.setup();
    await reachPriorities(user);

    await user.click(screen.getByRole("checkbox", { name: "Approve priority 2" }));
    await user.click(screen.getByRole("button", { name: /generate recommendations/i }));
    await screen.findByRole("heading", { name: /recommended actions/i });

    const body = fetchMock.requests[1].body;
    expect(body.priorities).toEqual([
      { id: "priority-2", text: derivePriorities(SAMPLE_BRIEFING)[1].text },
    ]);
    expect(body.messages).toEqual([
      { role: "user", content: expect.stringMatching(/generate recommendations/i) },
    ]);
  });

  it("invalidates priorities when the briefing is modified", async () => {
    const user = userEvent.setup();
    await reachPriorities(user);

    await user.click(screen.getByRole("button", { name: /back to briefing/i }));
    expect(screen.getByText(/editing the briefing will discard/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/regional briefing/i), " Updated.");

    const prioritiesStep = screen.getByRole("button", { name: /priorities/i });
    expect(prioritiesStep).toBeDisabled();
    expect(screen.queryByText(/editing the briefing will discard/i)).not.toBeInTheDocument();
  });
});

describe("Workspace – generation", () => {
  it("streams Markdown recommendations and supports follow-up questions", async () => {
    installBackend((request, attempt) =>
      generateStream(request, attempt === 1 ? RECOMMENDATIONS : ["Costs can be **shared**."]),
    );
    const user = userEvent.setup();
    await reachPriorities(user);
    await approveAllAndGenerate(user);

    const article = await screen.findByRole("article", { name: /ai recommendation/i });
    await within(article).findByRole("heading", { level: 2, name: "Recommended Actions" });
    expect(within(article).getByRole("heading", { level: 2, name: "Executive Summary" })).toBeInTheDocument();
    expect(within(article).getByText("low-cost").tagName).toBe("STRONG");
    expect(within(article).getAllByRole("listitem")).toHaveLength(2);
    expect(within(article).getByRole("link", { name: /guidance/i })).toHaveAttribute("target", "_blank");
    await waitFor(() => expect(article).toHaveAttribute("aria-busy", "false"));

    await user.click(within(article).getByRole("button", { name: /copy response/i }));
    // user-event installs a clipboard stub that we can read back.
    expect(await navigator.clipboard.readText()).toBe(RECOMMENDATIONS.join(""));
    expect(within(article).getByRole("button", { name: /copied/i })).toBeInTheDocument();

    // Follow-up: the history includes the first answer.
    await user.type(screen.getByLabelText(/ask a follow-up/i), "How do we fund this?{Enter}");
    expect(await screen.findByText("shared")).toBeInTheDocument();
    expect(screen.getByText("How do we fund this?")).toBeInTheDocument();

    const followUp = fetchMock.requests[2].body;
    expect(followUp.messages).toEqual([
      { role: "user", content: expect.any(String) },
      { role: "assistant", content: RECOMMENDATIONS.join("") },
      { role: "user", content: "How do we fund this?" },
    ]);
    expect(followUp.runId).not.toBe(fetchMock.requests[1].body.runId);
  });

  it("shows a failure and retries with a new runId without mixing old output", async () => {
    installBackend((request, attempt) => {
      const runId = String(request.body.runId);
      if (attempt === 1) {
        return mockStream(
          [
            sse(runId, 1, "response.delta", { text: "Broken partial" }),
            sse(runId, 2, "run.failed", {
              code: "provider_failed",
              message: "The AI provider failed.",
              retryable: true,
            }),
          ],
          request.signal,
        );
      }
      return generateStream(request, ["## Executive Summary\n\nRecovered answer."]);
    });
    const user = userEvent.setup();
    await reachPriorities(user);
    await approveAllAndGenerate(user);

    expect(await screen.findByText("The AI provider failed.")).toBeInTheDocument();
    expect(screen.getByText(/incomplete/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /retry/i }));

    expect(await screen.findByText("Recovered answer.")).toBeInTheDocument();
    expect(screen.queryByText(/broken partial/i)).not.toBeInTheDocument();
    expect(screen.queryByText("The AI provider failed.")).not.toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(1);

    const [first, second] = fetchMock.requests.slice(1).map((r) => r.body);
    expect(second.runId).not.toBe(first.runId);
    expect(second.messages).toEqual(first.messages);
  });

  it("hides Retry for non-retryable failures such as a missing API key", async () => {
    installBackend(() =>
      Response.json(
        {
          error: {
            code: "provider_not_configured",
            message: "OPENAI_API_KEY is not set.",
            retryable: false,
          },
        },
        { status: 500 },
      ),
    );
    const user = userEvent.setup();
    await reachPriorities(user);
    await approveAllAndGenerate(user);

    expect(await screen.findByText("OPENAI_API_KEY is not set.")).toBeInTheDocument();
    expect(screen.getByText(/retrying won.t help/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry/i })).not.toBeInTheDocument();
  });

  it("offers Retry when run.failed is retryable", async () => {
    installBackend((request) =>
      mockStream(
        [
          sse(String(request.body.runId), 1, "run.failed", {
            code: "provider_rate_limited",
            message: "Rate limited, try again.",
            retryable: true,
          }),
        ],
        request.signal,
      ),
    );
    const user = userEvent.setup();
    await reachPriorities(user);
    await approveAllAndGenerate(user);

    expect(await screen.findByText("Rate limited, try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("stops generation, keeps the partial answer and offers a retry", async () => {
    installBackend((request) => {
      const runId = String(request.body.runId);
      return mockStream([sse(runId, 1, "response.delta", { text: "Partial plan" })], request.signal, {
        keepOpen: true,
      });
    });
    const user = userEvent.setup();
    await reachPriorities(user);
    await approveAllAndGenerate(user);

    expect(await screen.findByText("Partial plan")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /stop generation/i }));

    expect(await screen.findByText(/stopped — partial response/i)).toBeInTheDocument();
    expect(screen.getByText("Partial plan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /stop generation/i })).not.toBeInTheDocument();
    expect(fetchMock.requests[1].signal?.aborted).toBe(true);
  });

  it("treats a stream that closes without run.completed as interrupted", async () => {
    installBackend((request) => {
      const runId = String(request.body.runId);
      return mockStream([sse(runId, 1, "response.delta", { text: "Cut off" })], request.signal);
    });
    const user = userEvent.setup();
    await reachPriorities(user);
    await approveAllAndGenerate(user);

    expect(await screen.findByText(/connection closed before the response was complete/i)).toBeInTheDocument();
  });
});

describe("Workspace – analysis cancellation", () => {
  it("cancels a running analysis and keeps the briefing", async () => {
    fetchMock = createFetchMock((request) => {
      const runId = String(request.body.runId);
      return mockStream(
        [sse(runId, 1, "step.started", { stepId: "analyze", label: "Analyzing regional briefing" })],
        request.signal,
        {
        keepOpen: true,
      });
    });
    vi.stubGlobal("fetch", fetchMock.fetchMock);
    const user = userEvent.setup();
    render(<Workspace />);

    await user.click(screen.getByRole("button", { name: /load example/i }));
    await user.click(screen.getByRole("button", { name: /analyze briefing/i }));
    expect(await screen.findByText("Analyzing regional briefing…")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^cancel$/i }));

    expect(await screen.findByText(/analysis cancelled/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/regional briefing/i)).toHaveValue(SAMPLE_BRIEFING);
    expect(fetchMock.requests[0].signal?.aborted).toBe(true);
  });
});
