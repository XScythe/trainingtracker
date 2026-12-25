import type { GuidedSets } from "./sessionSteps";

/** Set Guidance in words. `to` is the load or reps it asks for, e.g. "42.5 kg". */
export function guidanceText({ guidance, setsLeft }: GuidedSets, to: string | null): string {
  const next = setsLeft ? "Next set" : "Next time";
  switch (guidance.kind) {
    case "heavier":
      return `Light for you. ${next}: ${to}.`;
    case "lighter":
      return `Heavy for you. ${next}: ${to}.`;
    case "more-reps":
      return `You had more in you. ${next}: ${to}.`;
    case "limit":
      return guidance.targetRir === 1
        ? "That was your limit. Stop 1 rep sooner."
        : `That was your limit. Stop ${guidance.targetRir} reps sooner.`;
    case "same":
      return setsLeft ? "Hard enough. Do the same again." : "Hard enough.";
  }
}
