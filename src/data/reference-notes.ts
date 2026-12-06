import type { ReferenceTopic } from "@/lib/validation/schemas";

export interface ReferenceNote {
  topic: ReferenceTopic;
  title: string;
  note: string;
  /** Lower-case terms that indicate a briefing touches this topic. */
  keywords: readonly string[];
}

/** Fictional reference notes the analysis is grounded in. */
export const REFERENCE_NOTES: readonly ReferenceNote[] = [
  {
    topic: "jobs",
    title: "Jobs",
    note: "Employers report skills gaps. Small apprenticeship pilots could connect young people with local businesses.",
    keywords: [
      "unemployment",
      "unemployed",
      "jobs",
      "job",
      "employment",
      "employer",
      "skills",
      "youth",
      "young people",
      "apprentice",
      "labour",
      "labor",
      "workforce",
      "training",
      "livelihood",
    ],
  },
  {
    topic: "transport",
    title: "Transport",
    note: "Seasonal road closures delay access to markets. Maintaining existing routes may be more feasible than building new ones.",
    keywords: [
      "transport",
      "road",
      "roads",
      "route",
      "market",
      "markets",
      "rural",
      "connectivity",
      "access",
      "travel",
      "bus",
      "logistics",
      "infrastructure",
    ],
  },
  {
    topic: "flooding",
    title: "Flooding",
    note: "Drainage maintenance and early warnings could reduce disruption. Local delivery capacity is limited.",
    keywords: [
      "flood",
      "flooding",
      "floods",
      "drainage",
      "rain",
      "rainfall",
      "storm",
      "climate",
      "coastal",
      "weather",
      "disaster",
      "resilience",
    ],
  },
] as const;

export function formatReferenceNotes(): string {
  return REFERENCE_NOTES.map((n) => `${n.title}: ${n.note}`).join("\n");
}
