import type { GuidedSets } from "./liveSessionModule";

/** Set Guidance in words. `to` is the load or reps it asks for, e.g. "42.5 kg"; null where a button beside the words says that. */
export function guidanceText({ guidance, setsLeft }: GuidedSets, to: string | null): string {
  const next = to === null ? "" : ` ${setsLeft ? "Next set" : "Next time"}: ${to}.`;
  switch (guidance.kind) {
    case "heavier":
      return `Light for you.${next}`;
    case "lighter":
      return `Heavy for you.${next}`;
    case "more-reps":
      return `You had more in you.${next}`;
    case "limit":
      return guidance.targetRir === 1
        ? "That was your limit. Stop 1 rep sooner."
        : `That was your limit. Stop ${guidance.targetRir} reps sooner.`;
    case "same":
      return setsLeft ? "Hard enough. Do the same again." : "Hard enough.";
  }
}
