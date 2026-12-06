/**
 * Generates a unique id. Uses `crypto.randomUUID` when available (secure
 * contexts) and falls back to `crypto.getRandomValues` otherwise.
 */
export function createId(prefix?: string): string {
  let id: string;
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    id = crypto.randomUUID();
  } else {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return prefix ? `${prefix}_${id}` : id;
}

/** A new run id for every analysis/generation request (including retries). */
export const createRunId = () => createId("run");
