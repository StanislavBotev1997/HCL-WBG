/** The automatic first user message that requests the recommendations. */
export const INITIAL_REQUEST_MESSAGE =
  "Generate recommendations based on the briefing and the approved priorities.";

export const API_ROUTES = {
  analyze: "/api/analyze",
  generate: "/api/generate",
} as const;
