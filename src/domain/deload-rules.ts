import { citationsOf, type Citation } from "./goal-profile-targets";

/**
 * When the Weekly Review suggests a Deload. The cut-offs are editorial: Bell 2023 is a consensus of coaches that a
 * Deload manages fatigue and that falling performance and rising perceived effort are what call for one, and gives no
 * number of Sessions or reps in reserve (RIR); Zourdos 2016 is why a falling RIR at the same load counts as effort rising.
 */
export const DELOAD_RULES = {
  /** The Sessions of an Exercise that are looked at: its last this many. Fewer than this and nothing is judged. */
  sessions: 3,
  /** The RIR that must be lost, from the first of those Sessions to the last, at one load for the RIR to count as drifting down. */
  rirDrift: 1,
  sources: ["Bell 2023", "Zourdos 2016"] as const,
  note: "editorial",
};

export interface DeloadSources {
  citations: Citation[];
  note: string;
}

export const deloadSources = (): DeloadSources => ({ citations: citationsOf(DELOAD_RULES.sources), note: DELOAD_RULES.note });
