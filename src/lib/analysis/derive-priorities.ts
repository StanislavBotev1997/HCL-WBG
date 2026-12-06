import { REFERENCE_NOTES } from "@/data/reference-notes";
import type { Priority, ReferenceTopic } from "@/lib/validation/schemas";

/**
 * Mock analysis: matches a briefing against the reference notes and derives
 * three suggested priorities. Deterministic and side-effect free so it can be
 * unit tested.
 */

const TOPIC_PRIORITIES: Record<ReferenceTopic, string> = {
  jobs: "Pilot small apprenticeship schemes that connect young people with local employers",
  transport: "Maintain and weather-proof existing routes between rural communities and markets",
  flooding: "Strengthen drainage maintenance and community flood early-warning arrangements",
};

/** Used to fill the list when the briefing touches fewer than three topics. */
const FALLBACK_PRIORITIES = [
  "Build local delivery capacity through partnerships with community organisations",
  "Set up a low-cost monitoring framework to track progress and adjust plans",
  "Prioritise low-cost, quick-win interventions that can be delivered within existing budgets",
];

/** Topics the briefing touches, most-discussed first. */
export function rankTopics(briefing: string): ReferenceTopic[] {
  const text = ` ${briefing.toLowerCase().replace(/[^a-z0-9\s-]/g, " ")} `;
  const scores: Array<[ReferenceTopic, number]> = [];
  for (const note of REFERENCE_NOTES) {
    // Word-prefix match: "flood" also matches "flooding".
    const score = note.keywords.filter((keyword) => text.includes(` ${keyword}`)).length;
    if (score > 0) scores.push([note.topic, score]);
  }
  return scores.sort((a, b) => b[1] - a[1]).map(([topic]) => topic);
}

export function derivePriorities(briefing: string, count = 3): Priority[] {
  const texts = rankTopics(briefing)
    .slice(0, count)
    .map((topic) => TOPIC_PRIORITIES[topic]);

  for (const fallback of FALLBACK_PRIORITIES) {
    if (texts.length >= count) break;
    texts.push(fallback);
  }

  return texts.map((text, index) => ({ id: `priority-${index + 1}`, text }));
}

const topicTitle = (topic: ReferenceTopic) =>
  REFERENCE_NOTES.find((n) => n.topic === topic)?.title.toLowerCase() ?? topic;

/** Summary for the `analyze` step, e.g. "Identified 3 themes: jobs, transport, flooding." */
export function summarizeBriefing(briefing: string): string {
  const topics = rankTopics(briefing);
  const words = briefing.trim().split(/\s+/).length;
  if (topics.length === 0) {
    return `Reviewed ${words} words; no specific reference themes detected.`;
  }
  return `Identified ${topics.length} ${topics.length === 1 ? "theme" : "themes"}: ${topics
    .map(topicTitle)
    .join(", ")}.`;
}

/** Summary for the `references` step, e.g. "Matched 3 of 3 reference notes (…)." */
export function summarizeReferences(briefing: string): string {
  const topics = rankTopics(briefing);
  if (topics.length === 0) {
    return `No reference notes matched; general priorities will be suggested.`;
  }
  return `Matched ${topics.length} of ${REFERENCE_NOTES.length} reference notes (${topics
    .map((t) => REFERENCE_NOTES.find((n) => n.topic === t)?.title)
    .join(", ")}).`;
}
