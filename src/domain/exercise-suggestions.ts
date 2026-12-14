/**
 * Which Exercises an Import Source's exercise name may mean: the fuzzy ranking offered for review. It never decides by
 * itself; only the same name, or a remembered Exercise Mapping, imports without asking.
 */
export interface SuggestibleExercise {
  id: string;
  name: string;
  /** The library Equipment tag it is listed under, or null. */
  equipment: string | null;
  custom: boolean;
  excluded: boolean;
}

export interface ExerciseSuggestion<T> {
  exercise: T;
  /** How likely the name means this Exercise, from 0 to 1; 1 only for the Exercise's own name. */
  confidence: number;
}

/** Suggestions below this share too little with the name to be worth offering. */
const LEAST_CONFIDENCE = 0.5;
const MOST_SUGGESTIONS = 3;

/** Short forms, spellings and synonyms, each written the way the library writes it. */
const SAID_AS: Record<string, string> = {
  alt: "alternate",
  alternating: "alternate",
  barbel: "barbell",
  bb: "barbell",
  bw: "bodyweight",
  cg: "close grip",
  db: "dumbbell",
  dec: "decline",
  delt: "deltoid",
  dumbell: "dumbbell",
  ext: "extension",
  flye: "fly",
  inc: "incline",
  kb: "kettlebell",
  lever: "machine",
  military: "overhead",
  ohp: "overhead press",
  rdl: "romanian deadlift",
  wg: "wide grip",
};

/** Words written as one or as two, and phrases that say nothing: "medium grip" is how the library names the usual grip. */
const PHRASES: [RegExp, string][] = [
  [/\b(pull|push|chin|sit|step) ups?\b/g, "$1up"],
  [/\b(push|pull) downs?\b/g, "$1down"],
  [/\bdead lift\b/g, "deadlift"],
  [/\bskull crusher\b/g, "skullcrusher"],
  [/\bkick back\b/g, "kickback"],
  [/\b(body weight|body only)\b/g, "bodyweight"],
  [/\b(e z|ez)( curl)?( bar)?\b/g, "ez"],
  [/\b(medicine|exercise) ball\b/g, "ball"],
  [/\bmedium grip\b/g, ""],
];

const FILLER = new Set(["a", "of", "the", "with"]);
const EQUIPMENT_WORDS = new Set(["ball", "band", "barbell", "bodyweight", "cable", "dumbbell", "ez", "kettlebell", "machine", "smith"]);

const singular = (word: string) => {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(ss|ch|sh)es$/.test(word)) return word.slice(0, -2);
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
};

function wordsOf(text: string): string[] {
  const plain = text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((word) => {
      const one = singular(word);
      return SAID_AS[one] ?? one;
    })
    .join(" ");
  const joined = PHRASES.reduce((said, [written, as]) => said.replace(written, as), plain);
  return [...new Set(joined.split(" ").filter((word) => word !== "" && !FILLER.has(word)))];
}

interface Said {
  /** The words naming what is done. */
  core: string[];
  /** The words naming what it is done with. */
  equipment: string[];
}

function saidIn(text: string): Said {
  const words = wordsOf(text);
  return {
    core: words.filter((word) => !EQUIPMENT_WORDS.has(word)),
    equipment: words.filter((word) => EQUIPMENT_WORDS.has(word)),
  };
}

/** Whether two words are the same but for one letter added, left out or changed. */
function oneLetterApart(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;
  let at = 0;
  while (at < short.length && short[at] === long[at]) at++;
  return short.slice(short.length === long.length ? at + 1 : at) === long.slice(at + 1);
}

const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && oneLetterApart(a, b));

/** The share of words two names have in common, in any order (the Dice coefficient). */
function overlap(a: readonly string[], b: readonly string[]): number {
  const left = [...b];
  let shared = 0;
  for (const word of a) {
    const at = left.findIndex((other) => sameWord(word, other));
    if (at === -1) continue;
    left.splice(at, 1);
    shared++;
  }
  return a.length + b.length === 0 ? 0 : (2 * shared) / (a.length + b.length);
}

/** How far the Equipment the name says agrees with the Exercise's: what its own name says and what it is listed under. */
function equipmentAgreement(asked: readonly string[], named: readonly string[], listed: readonly string[]): number {
  // A word of the Exercise's name the Import Source did not say marks a variant of what was asked for.
  const unasked = named.some((word) => !asked.includes(word)) ? 0.95 : 1;
  if (asked.length === 0) return unasked;
  const has = new Set([...named, ...listed]);
  if (has.size === 0) return 0.85;
  const agreeing = asked.filter((word) => has.has(word)).length;
  const agreement = agreeing === asked.length ? 1 : agreeing > 0 ? 0.85 : 0.6;
  return agreement * unasked;
}

/** An Exercise as names are compared with it, read once however many names there are. */
interface Candidate<T> {
  exercise: T;
  written: string;
  named: Said;
  listed: string[];
}

function candidateOf<T extends SuggestibleExercise>(exercise: T): Candidate<T> {
  return {
    exercise,
    written: exercise.name.trim().toLowerCase(),
    named: saidIn(exercise.name),
    listed: saidIn(exercise.equipment ?? "").equipment,
  };
}

function confidenceOf(name: string, asked: Said, { written, named, listed }: Candidate<unknown>): number {
  if (written === name.trim().toLowerCase()) return 1;
  // A name that is nothing but Equipment is compared whole.
  const words = asked.core.length > 0 ? overlap(asked.core, named.core) : overlap(asked.equipment, named.equipment);
  return Math.min(words * equipmentAgreement(asked.equipment, named.equipment, listed), 0.99);
}

const wordCount = ({ named }: Candidate<unknown>) => named.core.length + named.equipment.length;

/**
 * For each of `names`, the Exercises it may mean, most likely first: at most three, none that shares too little with it,
 * and never an Excluded Exercise. Word order, plurals, abbreviations and Equipment words are read past.
 */
export function suggestExercises<T extends SuggestibleExercise>(
  names: readonly string[],
  exercises: readonly T[],
): Map<string, ExerciseSuggestion<T>[]> {
  const candidates = exercises.filter((exercise) => !exercise.excluded).map(candidateOf);
  const suggested = (name: string) => {
    const asked = saidIn(name);
    return candidates
      .map((candidate) => ({ candidate, confidence: confidenceOf(name, asked, candidate) }))
      .filter(({ confidence }) => confidence >= LEAST_CONFIDENCE)
      .sort(
        (a, b) =>
          b.confidence - a.confidence ||
          // Of two that fit alike, the user's own, then the plainer.
          Number(b.candidate.exercise.custom) - Number(a.candidate.exercise.custom) ||
          wordCount(a.candidate) - wordCount(b.candidate) ||
          a.candidate.exercise.name.localeCompare(b.candidate.exercise.name),
      )
      .slice(0, MOST_SUGGESTIONS)
      .map(({ candidate, confidence }) => ({ exercise: candidate.exercise, confidence }));
  };
  return new Map(names.map((name) => [name, suggested(name)]));
}
