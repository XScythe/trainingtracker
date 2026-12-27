/** A step's own number at its start, which the list it stands in shows already. */
const OWN_NUMBER = /^\s*\d+[.)]\s+/;
/** Between two sentences: after a full stop and its closing bracket, before a capital; the library leaves out some of the spaces. */
const SENTENCE_END = /(?<=[.!?][)"”]?)\s+(?=[A-Z("“])|(?<=[a-z)][.!?])(?=[A-Z][a-z])/;
const TIP = /^\(?(?:Tip|Note|Caution|Important)\b/i;

/** One sentence of a step; an `aside` is advice about it and nothing to do, such as "Tip: Go slowly." */
export interface StepSentence {
  text: string;
  aside: boolean;
}

/**
 * An Exercise's instructions as they are read beside a machine: each step apart, and each of its sentences on a line of its own. The
 * library writes a step as one paragraph.
 */
export function instructionSteps(instructions: readonly string[]): StepSentence[][] {
  return instructions
    .map((step) =>
      step
        .replace(OWN_NUMBER, "")
        .split(SENTENCE_END)
        .map((sentence) => sentence.replaceAll(/\s+/g, " ").trim())
        .filter((text) => text !== "")
        .map((text) => ({ text, aside: TIP.test(text) })),
    )
    .filter((sentences) => sentences.length > 0);
}
