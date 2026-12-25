import type { LibraryExercise } from "./exercise-library";
import { foldText, oneLetterApart, SAID_AS, singular } from "./exercise-words";
import { alsoCalled, STAPLE_COUNT, stapleRank } from "./staple-exercises";

/** From and up to where in a name, by its characters. */
type NamePart = readonly [from: number, to: number];

export interface FoundExercise<T> {
  exercise: T;
  /** What of its name was searched for, in order and apart from each other. */
  parts: NamePart[];
}

/** A word that finds an Exercise. */
interface Word {
  text: string;
  /** How much a hit on the whole word says, up to 1 for a word of the Exercise's own name. */
  weight: number;
  /** Where it stands in the name; null for one the name does not hold. */
  part: NamePart | null;
}

interface Entry<T> {
  exercise: T;
  /** The name as `written` in a search. */
  name: string;
  words: Word[];
  /** How many words the name has. */
  length: number;
  staple: number;
}

export type ExerciseIndex<T> = readonly Entry<T>[];

const OF_MUSCLE = 0.92;
const OF_ANOTHER_NAME = 0.9;
const OF_EQUIPMENT = 0.6;
/** What the first of a word is worth beside the whole of it. */
const BEGUN = 0.75;
const MISSPELT = 0.5;
/** Each word of a name that was not asked for marks a variant of what was. */
const UNASKED = 0.04;
const MOST_UNASKED = 6;
/** Of Exercises that fit about alike, those done before and the common ones come first. */
const DONE_BEFORE = 0.3;
const COMMON = 0.3;
const LEAST_COMMON = 0.15;

/** A shorter word has too many others a letter away. */
const SHORTEST_MISSPELT = 4;

/** How else the library's muscles are asked for. */
const MUSCLE_ALSO: Record<string, string> = {
  abdominals: "abs core stomach",
  abductors: "hips",
  adductors: "groin inner thigh",
  biceps: "arms",
  forearms: "arms grip wrist",
  glutes: "butt legs",
  hamstrings: "legs",
  lats: "back",
  quadriceps: "legs quads thigh",
  shoulders: "delts",
  triceps: "arms",
  chest: "pecs",
};
const EQUIPMENT_ALSO: Record<string, string> = { "body only": "bodyweight" };

const FILLER = new Set(["a", "an", "and", "of", "on", "the", "to", "with"]);

interface Spelt {
  /** As it is compared: folded and singular. */
  text: string;
  /** Folded only: a word half typed may end in an s that is no plural, as "pres" does. */
  typed: string;
  part: NamePart;
}

/** The words of `text`, each with where it stands. An apostrophe parts no word: "farmer's" is "farmers". */
function wordsIn(text: string): Spelt[] {
  return [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu)].map((match) => {
    const typed = foldText(match[0]).replace(/['’]/g, "");
    return { text: singular(typed), typed, part: [match.index, match.index + match[0].length] };
  });
}

/** Two words said as one, as "pull up" is "pullup". */
function joined(words: readonly Spelt[], at: number): (Spelt & { second: Spelt }) | null {
  const [first, second] = [words[at], words[at + 1]];
  if (!first || !second) return null;
  const typed = first.typed + second.typed;
  return { text: singular(typed), typed, part: [first.part[0], second.part[1]], second };
}

/** Reads every name once, so that a search over the whole library keeps up with typing. */
export function indexExercises<T extends LibraryExercise & { category?: string; movementPattern?: string }>(
  exercises: readonly T[],
): ExerciseIndex<T> {
  return exercises.map((exercise) => {
    const named = wordsIn(exercise.name);
    const other = (text: string, weight: number): Word[] => wordsIn(text).map((word) => ({ text: word.text, weight, part: null }));
    const words: Word[] = [
      ...named.map(({ text, part }) => ({ text, weight: 1, part })),
      ...named.flatMap((_, at) => {
        const pair = joined(named, at);
        return pair ? [{ text: pair.text, weight: 1, part: pair.part }] : [];
      }),
      ...alsoCalled(exercise.id).flatMap((name) => other(name, OF_ANOTHER_NAME)),
      ...exercise.primaryMuscles.flatMap((muscle) => other(`${muscle} ${MUSCLE_ALSO[muscle] ?? ""}`, OF_MUSCLE)),
      ...(exercise.category === "cardio" || exercise.movementPattern === "cardio" ? other("cardio", OF_MUSCLE) : []),
      ...(exercise.equipment ? other(EQUIPMENT_ALSO[exercise.equipment] ?? exercise.equipment, OF_EQUIPMENT) : []),
    ];
    const rank = stapleRank(exercise.id);
    const staple = rank === null ? 0 : COMMON - (COMMON - LEAST_COMMON) * (rank / STAPLE_COUNT);
    // The library calls the usual grip a medium one: it marks no variant.
    const length = named.filter(({ text }) => text !== "medium" && text !== "grip").length;
    return { exercise, name: named.map((word) => word.text).join(" "), words, length, staple };
  });
}

/** Whether two letters beside each other changed places, the commonest slip of a thumb. */
function swapped(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  return a[at] === b[at + 1] && a[at + 1] === b[at] && a.slice(at + 2) === b.slice(at + 2);
}

/** Whether `asked` is `word`, or the beginning of it, but for one slip. */
function nearly(asked: string, word: string): boolean {
  if (asked.length < SHORTEST_MISSPELT) return false;
  return [-1, 0, 1].some((more) => {
    const begun = word.slice(0, asked.length + more);
    return oneLetterApart(asked, begun) || swapped(asked, begun);
  });
}

interface Hit {
  score: number;
  parts: NamePart[];
}

/** Whether two words are near each other, each pair looked at once: the names of the library share most of their words. */
function nearness(): (asked: string, word: string) => boolean {
  const known = new Map<string, boolean>();
  return (asked, word) => {
    const pair = `${asked} ${word}`;
    const near = known.get(pair) ?? nearly(asked, word);
    known.set(pair, near);
    return near;
  };
}

type Near = ReturnType<typeof nearness>;
const strict: Near = () => false;

/** How well one word of a search is found among an Exercise's; null when it is not. */
function hitOf(asked: Pick<Spelt, "text" | "typed">, words: readonly Word[], near: Near): Hit | null {
  let best: Hit | null = null;
  for (const { text, weight, part } of words) {
    const begun = text.startsWith(asked.typed) ? asked.typed : text.startsWith(asked.text) ? asked.text : null;
    const fits =
      text === asked.text ? 1 : begun !== null ? BEGUN + (0.2 * begun.length) / text.length : near(asked.text, text) ? MISSPELT : 0;
    if (fits === 0 || (best && best.score >= weight * fits)) continue;
    // Of a word half typed only that half; two words read as one are marked whole.
    const half = part && fits < 1 && begun !== null && part[1] - part[0] <= text.length + 1;
    best = { score: weight * fits, parts: part ? [half ? [part[0], Math.min(part[1], part[0] + begun.length)] : part] : [] };
  }
  return best;
}

/** What a short form stands for, every word of it found. */
function meantBy(short: string, words: readonly Word[], near: Near): Hit | null {
  const meant = Object.hasOwn(SAID_AS, short) ? wordsIn(SAID_AS[short]!) : [];
  const hits = meant.map((word) => hitOf(word, words, near)).filter((hit) => hit !== null);
  if (meant.length === 0 || hits.length < meant.length) return null;
  return { score: hits.reduce((sum, hit) => sum + hit.score, 0) / hits.length, parts: hits.flatMap((hit) => hit.parts) };
}

const better = (a: Hit | null, b: Hit | null) => (!a || (b && b.score > a.score) ? b : a);

/** A whole search among an Exercise's words, each word of it as typed, by what it is short for, or as one with the next. */
function matchOf(asked: readonly Spelt[], words: readonly Word[], near: Near): Hit | null {
  let score = 0;
  const parts: NamePart[] = [];
  const found = (word: Spelt) => better(hitOf(word, words, near), meantBy(word.text, words, near));
  for (let at = 0; at < asked.length; at++) {
    const own = found(asked[at]!);
    const pair = joined(asked, at);
    const both = pair && hitOf(pair, words, strict);
    // "pull up" is one word of "Pullups"; "bench press" is two of any other, and found as two.
    if (both && 2 * both.score > (own?.score ?? 0) + (found(pair.second)?.score ?? 0)) {
      score += 2 * both.score;
      parts.push(...both.parts);
      at++;
    } else if (own) {
      score += own.score;
      parts.push(...own.parts);
    } else return null;
  }
  return { score: score / asked.length, parts };
}

function apart(parts: readonly NamePart[]): NamePart[] {
  const merged: NamePart[] = [];
  for (const [from, to] of [...parts].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && from <= last[1]) merged[merged.length - 1] = [last[0], Math.max(last[1], to)];
    else merged.push([from, to]);
  }
  return merged;
}

/**
 * The Exercises `search` may mean, the likeliest first. Every word of it is found in the name, another name, the primary muscle or the
 * Equipment, in any order, in full, begun or in short ("db", "ohp"); singular and plural are one. Only when nothing fits as typed is
 * a slip of one letter a word forgiven, so that a slip never crowds what was spelt right. Of those that fit about alike the common
 * ones and those `done` before come first. A search without a word finds everything, in the order of the index.
 */
export function searchExercises<T extends { id: string }>(
  index: ExerciseIndex<T>,
  search: string,
  done: ReadonlySet<string> = new Set(),
): FoundExercise<T>[] {
  const typed = wordsIn(search);
  const telling = typed.filter((word) => !FILLER.has(word.text));
  const asked = telling.length > 0 ? telling : typed;
  if (asked.length === 0) return index.map(({ exercise }) => ({ exercise, parts: [] }));
  const whole = typed.map((word) => word.text).join(" ");
  const found = (near: Near) =>
    index.flatMap((entry) => {
      const hit = matchOf(asked, entry.words, near);
      if (!hit) return [];
      const unasked = Math.min(MOST_UNASKED, Math.max(0, entry.length - asked.length));
      const score =
        hit.score +
        entry.staple +
        (done.has(entry.exercise.id) ? DONE_BEFORE : 0) -
        UNASKED * unasked +
        // Typed out in full, it is meant.
        (entry.name === whole ? 1 : 0);
      return [{ entry, score, parts: hit.parts }];
    });
  const asTyped = found(strict);
  return (asTyped.length > 0 ? asTyped : found(nearness()))
    .sort((a, b) => b.score - a.score || a.entry.length - b.entry.length || (a.entry.name < b.entry.name ? -1 : 1))
    .map(({ entry, parts }) => ({ exercise: entry.exercise, parts: apart(parts) }));
}
