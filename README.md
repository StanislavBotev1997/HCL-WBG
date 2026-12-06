# Regional Insights: country and regional analysis assistant

A Next.js + TypeScript app that turns a country or regional briefing into practical recommendations in three steps:

1. **Briefing.** Type a briefing or load the Solana example. A mocked backend analyses it and checks the reference notes. The UI shows each step's progress live.
2. **Priorities.** Review the three suggested priorities. You can edit, remove, add and approve them. Only approved priorities move on to the next step.
3. **Recommendations.** A real LLM call is streamed into the page as Markdown. You can stop it, retry it, copy the answer, or ask follow-up questions.

> **Recording:** [watch the demo on Google Drive](https://drive.google.com/file/d/1qwZp3KFOD8xSvoR4mVTeZr6tExY7ZrYR/view?usp=drive_link)

---

## Quick start (about 2 minutes)

Requires **Node 22.12 or newer**. `.nvmrc` pins Node 24 LTS.

```bash
npm install
cp .env.example .env.local   # then fill in ONE provider (see below)
npm run dev                  # http://localhost:3000
```

Steps 1 and 2 (briefing and priorities) work **with no configuration**. Step 3 (recommendations) needs one LLM provider.

### Configure an LLM provider

The quickest free option is Google Gemini:

1. Create a free API key at <https://aistudio.google.com/apikey>.
2. Put these lines in `.env.local`:

   ```env
   AI_PROVIDER=openai-compatible
   LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
   LLM_API_KEY=<your key>
   LLM_MODEL=gemini-3.5-flash-lite
   ```

3. Restart `npm run dev`.

All supported providers:

| Provider | Variables in `.env.local` |
| --- | --- |
| **Any OpenAI-compatible Chat Completions API** (Gemini, Groq, Ollama…) | `AI_PROVIDER=openai-compatible`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` (not needed for Ollama) |
| **OpenAI** (the default; uses the Responses API) | `OPENAI_API_KEY`, `OPENAI_MODEL` |
| **Azure OpenAI** | the OpenAI variables, plus `OPENAI_BASE_URL=https://<resource>.openai.azure.com/openai/v1/`; `OPENAI_MODEL` is the deployment name |

`.env.example` has ready-to-uncomment blocks for Gemini, Groq and Ollama. Keys are read only on the server and never reach the browser.

If no provider is configured, generation shows a clear configuration message instead of a Retry button.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | development server |
| `npm test` | 100 tests (Vitest + React Testing Library) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run build` / `npm start` | production build and server |

### Try the API directly

```bash
curl -N -X POST http://localhost:3000/api/analyze \
  -H 'content-type: application/json' \
  -d '{"runId":"run-12345678","briefing":"Solana faces youth unemployment, weak transport and coastal flooding."}'
```

---

## Requirements checklist

| Requirement | Where it is met |
| --- | --- |
| Briefing input, analysis progress, editable priorities, approval | `src/components/briefing`, `analysis`, `priorities` |
| Exact SSE contract `data: {runId, seq, type, payload}` | `src/lib/streaming/sse-server.ts`, schemas in `src/lib/validation/schemas.ts` |
| Events `step.started`, `step.completed`, `priorities.proposed`, `response.delta`, `run.completed`, `run.failed` | `src/lib/analysis/run-analysis.ts`, `src/app/api/generate/route.ts` |
| Real streamed LLM output (free tier allowed) | `src/lib/ai/`, verified end to end with Gemini |
| Server-side adapter that can later point to Azure | `LLMProvider` interface in `src/lib/ai/provider.ts`, selected in `src/lib/ai/index.ts` |
| Reliable streaming: split chunks, UTF-8, stale runs, stop/retry | `src/lib/streaming/`, `src/hooks/`, `src/lib/workflow/reducer.ts` |
| Tests | `src/tests/` (100 tests) |
| README, `.env.example`, recording | this file, `.env.example`, [recording](https://drive.google.com/file/d/1qwZp3KFOD8xSvoR4mVTeZr6tExY7ZrYR/view?usp=drive_link) |

---

## API contract

| Endpoint | Request body |
| --- | --- |
| `POST /api/analyze` | `{ runId, briefing }` |
| `POST /api/generate` | `{ runId, briefing, priorities, messages }` |

Both endpoints return `text/event-stream`. Each event is one UTF-8 JSON `data:` line followed by a blank line:

```
data: {"runId":"r1","seq":1,"type":"response.delta","payload":{"text":"Suggested priorities"}}

```

| Endpoint | Event sequence |
| --- | --- |
| analyze | `step.started {stepId,label}` → `step.completed {stepId,summary}` for `analyze`, then the same pair for `references` → `priorities.proposed {priorities:[{id,text}]}` → `run.completed {}` |
| generate | `response.delta {text}`, repeated → `run.completed {}` |
| either | may end with `run.failed {code,message,retryable}` instead |

`seq` starts at 1 and increases by one for each event in a run.

All request and event shapes are Zod schemas in `src/lib/validation/schemas.ts`. The server and the client share them: requests are validated on arrival, and every incoming event is validated before it is used.

**Errors**
- Errors that happen **before** the stream opens return JSON `{ error: { code, message, retryable } }` with a real HTTP status:
  - invalid body: 400
  - missing configuration: 500
  - rate limit: 429
  - provider authentication failure: 502
- Failures that happen **mid-stream** are sent as a `run.failed` event.

---

## Technical approach

### Project structure

```
src/
  app/api/analyze, app/api/generate   route handlers (SSE)
  lib/streaming/   sse-parser, sse-client (browser), sse-server (routes), delta-buffer
  lib/ai/          LLMProvider interface, OpenAI + OpenAI-compatible adapters, prompt
  lib/analysis/    mocked analysis and priority derivation
  lib/validation/  Zod schemas (the contract)
  lib/workflow/    reducer (single source of truth for UI state)
  hooks/           useWorkflow, useAnalysis, useGeneration, useAutoScroll
  components/      briefing, analysis, priorities, recommendations, layout, ui (shadcn)
  data/            sample briefing and fictional reference notes
  tests/           Vitest + React Testing Library
```

### Streaming client (`src/lib/streaming/`)

`EventSource` cannot send a POST body, so the client uses `fetch`, `ReadableStream`, `TextDecoder` and `AbortController`.

- **`sse-parser.ts`** is an incremental parser that follows the SSE spec. It handles:
  - events split at any byte
  - several events in one chunk
  - CRLF, CR and LF line endings, including a CRLF split across chunks
  - multi-line data and comments
  - multi-byte UTF-8 characters split across network chunks, via a streaming `TextDecoder`
- **`sse-client.ts`** (`streamSSE`):
  - ignores events whose `runId` is not the current run's
  - ignores duplicate `seq` values and treats a gap as a protocol error
  - stops on `run.completed` or `run.failed`, even when more events arrive in the same chunk
  - always releases the reader
  - returns one of three results: `completed`, `aborted` (the user stopped it) or `error`. An error has a kind (`server`, `http`, `network`, `interrupted` or `protocol`) and a `retryable` flag. A stream that closes without a terminal event counts as an **interruption**.
- **`sse-server.ts`** is the route helper:
  - numbers the events and writes the `data:` lines
  - passes a client disconnect to the LLM call as an `AbortSignal`, so pressing Stop also cancels the request to the provider

**No stale output.** Every request, including retries and follow-ups, gets a new `runId` from `crypto.randomUUID`. Output from old runs is filtered out at three levels:
- the SSE client checks the `runId` on every event
- the hooks track the active run, abort the previous request and discard its buffered text
- the reducer ignores actions for any run that is no longer active

### State (`src/lib/workflow/reducer.ts`, `src/hooks/`)

One `useReducer` holds the whole workflow:
- the current stage and the briefing
- the briefing that was analysed
- analysis progress
- the editable priorities, each with an `approved` flag
- generation status
- the message history

There is no Redux, and nothing is stored twice. For example, approved priorities are derived from the list, and the streamed answer is the last assistant message.

How edits, stopping and retrying behave:
- Editing a briefing that has already been analysed discards its priorities and recommendations. The UI warns about this first.
- Changing the approved priorities discards recommendations that no longer match them.
- **Stop** keeps the partial answer and labels it "Stopped".
- **Retry** replaces the failed or stopped answer, using a new `runId`.
- Retry is offered only when the failure is `retryable`. For a missing API key, for example, the UI shows guidance instead.
- Leaving the recommendations step while text is streaming stops the stream.

### LLM adapter (`src/lib/ai/`)

The routes depend only on `LLMProvider.streamText({ instructions, messages, signal })`. All provider-specific code sits behind that interface:

- `openai-provider.ts` uses the OpenAI Responses API. It also works with Azure OpenAI through `OPENAI_BASE_URL`.
- `openai-compatible-provider.ts` uses Chat Completions, for free-tier and local models.
- `index.ts` (`getLLMProvider`) is the only code that reads the provider environment variables. A dedicated Azure provider (for example, Entra ID authentication) would be one more `case` here, with no change to the frontend.

The prompt (`prompt.ts`) asks for five sections:
- Executive Summary
- Recommended Actions
- Implementation Timeline
- Expected Outcomes
- Risks and Mitigation

It also tells the model to:
- respect the approved priorities and limited funding
- not invent statistics
- label any assumptions

The briefing and priorities sit in delimited blocks that are marked as data, not instructions.

### Safe handling of model output

- Markdown is rendered with `react-markdown` and `remark-gfm`. **Raw HTML in model output is never rendered**: the app uses no `dangerouslySetInnerHTML` and no `rehype-raw`.
- Links open in a new tab with `rel="noopener noreferrer"`.
- Every event payload is validated against its schema before use.
- Upstream errors are mapped to safe messages. Raw provider responses and keys never reach the client.
- An empty "successful" generation counts as a failure (`run.failed: empty_response`).

---

## Design decisions

- **Guided, linear workspace.** A centred page with a clickable three-step stepper and no sidebar. Each step has one clear primary action, and completed steps can be revisited.
- **Explicit approval.** Suggested priorities start unapproved. "Approve all" covers the common case, and the Generate button explains why it is disabled. Priorities the user adds count as approved.
- **Readable progress.** The analysis panel shows each step's label and the server's summary (for example "Matched 3 of 3 reference notes") and has a Cancel button.
- **Smooth streaming.**
  - Text deltas are batched into one render per animation frame.
  - Finished messages are memoised, so they are not re-parsed on every token.
  - The page auto-scrolls only while you are at the bottom. If you scroll up, a "Jump to latest" button appears instead.
- **Accessibility.**
  - semantic landmarks, labelled controls and visible focus rings
  - `aria-current="step"` on the stepper, and checkbox semantics on the approval toggles
  - polite live regions for status updates; individual tokens are not announced
  - focus moves to the new step's heading when you navigate
  - full keyboard support: Enter saves an edit, Escape cancels
  - `prefers-reduced-motion` is respected
- **Visual style.** A light, neutral look (shadcn/ui and Tailwind) with one blue accent. Layouts adapt to phone and desktop widths.

---

## Tests (`src/tests`, 100 tests)

| File | What it covers |
| --- | --- |
| `sse-parser` | events split at every byte boundary; several events in one chunk; the contract's example line; a CRLF split across chunks; BOM; unterminated events |
| `sse-client` | UTF-8 characters split across chunks; stopping after a terminal event; stale `runId`; duplicate and missing `seq`; interruption vs. user abort; network, HTTP and invalid-payload errors; the `retryable` flag |
| `api-routes` | exact wire format (only `data:` lines); analyze event order and payloads; generate deltas, empty response, mid-stream failure, missing configuration and 429, using a fake provider |
| `ai-providers` | both adapters against mocked upstream streams; error mapping; provider selection and configuration errors |
| `workflow-reducer` | stale-run protection, briefing invalidation, priority edits, retry, stop, empty response, follow-ups |
| `briefing-form`, `workspace` | full user flows against a mocked `fetch`: validation, the example briefing, analysis summaries, editing/removing/adding/approving priorities, sending only approved priorities, streamed Markdown, copy, follow-up history, retry with a new `runId` and no stale text, Retry hidden when not retryable, stop, interruption, cancelled analysis |

---

## Tradeoffs and limitations

- **Mocked analysis.** Keyword matching against the three reference notes, with general priorities filling any gaps. It is deterministic and quick to demo, but it is not real analysis.
- **No persistence.** Refreshing the page starts over, which matches the "no database" scope.
- **No stream resumption.** A dropped stream is reported as interrupted, and Retry starts a new run.
- **Full history on each follow-up.** The whole conversation is sent each time, capped at 40 messages. A long session would need summarisation or state kept on the provider side.
- **No authentication or rate limiting** on the routes. That is fine locally, but both are needed before a public deployment.
- **Provider coverage.** Gemini was tested end to end. The OpenAI and Azure paths follow the official documentation and are covered by tests against mocked upstreams.

