import { searchExercises, indexExercises } from "./exercise-search";
import { stapleRank } from "./staple-exercises";

export interface LibraryExercise {
  id: string;
  name: string;
  equipment: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
}

export interface LibraryFilter {
  search?: string | undefined;
  muscle?: string | undefined;
  equipment?: string | undefined;
}

/** The Exercises a filter leaves: in their own order, or with a search the likeliest first. */
export function filterExercises<T extends LibraryExercise>(exercises: readonly T[], { search, muscle, equipment }: LibraryFilter): T[] {
  const left = exercises.filter(
    (e) =>
      (!muscle || e.primaryMuscles.includes(muscle) || e.secondaryMuscles.includes(muscle)) && (!equipment || e.equipment === equipment),
  );
  return search?.trim() ? searchExercises(indexExercises(left), search).map(({ exercise }) => exercise) : left;
}

export function libraryFilterOptions(exercises: readonly LibraryExercise[]) {
  const muscles = new Set<string>();
  const equipment = new Set<string>();
  for (const e of exercises) {
    for (const m of [...e.primaryMuscles, ...e.secondaryMuscles]) muscles.add(m);
    if (e.equipment) equipment.add(e.equipment);
  }
  return { muscles: [...muscles].sort(), equipment: [...equipment].sort() };
}

/** The muscles to choose from, those of the most common Exercises first, then the rest by name. */
export function musclesByUse(exercises: readonly LibraryExercise[]): string[] {
  const first = new Map<string, number>();
  for (const e of exercises) {
    const rank = stapleRank(e.id) ?? Infinity;
    const [main, ...others] = [...e.primaryMuscles, ...e.secondaryMuscles];
    if (main !== undefined) first.set(main, Math.min(rank, first.get(main) ?? Infinity));
    for (const m of others) if (!first.has(m)) first.set(m, Infinity);
  }
  return [...first].sort(([a, x], [b, y]) => (x === y ? (a < b ? -1 : 1) : x - y)).map(([muscle]) => muscle);
}

/** Why Exercises stand together before anything is searched for. */
export type ShelfKind = "favorite" | "together" | "recent" | "common" | "others";

export interface Shelf<T> {
  kind: ShelfKind;
  exercises: T[];
}

/** An Exercise done before, with the Session it was last done in. */
export interface DoneBefore {
  exerciseId: string;
  sessionId: string;
}

/** Few enough that the common ones begin on the first screen. */
const MOST_RECENT = 5;
/** Two or so of each muscle; with a muscle chosen, all of its own. */
const MOST_COMMON = 24;

/**
 * The library as it is looked through without a search: first the `favorites`, then what was done in the same Session last time as the Exercises `here`
 * already, then what was done lately, then the common ones, then all the rest by name. `done` is newest first. Each Exercise stands
 * once, and one that is `here` is not proposed again. Cardio is recorded elsewhere, so it is never proposed. With a `muscle`, what
 * trains it first of all stands before what it only helps in.
 */
export function shelves<T extends LibraryExercise & { movementPattern: string }>(
  exercises: readonly T[],
  {
    done = [],
    here = [],
    favorites = [],
    muscle,
  }: { done?: readonly DoneBefore[]; here?: readonly string[]; favorites?: readonly string[]; muscle?: string | undefined } = {},
): Shelf<T>[] {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const taken = new Set<string>();
  const take = (found: readonly (T | undefined)[], most = Infinity) => {
    const own = found.filter((e): e is T => e !== undefined && !taken.has(e.id)).slice(0, most);
    for (const e of own) taken.add(e.id);
    return own;
  };
  const proposed = (e: T | undefined) => (e && e.movementPattern !== "cardio" && !here.includes(e.id) ? e : undefined);
  const beside = new Set(done.filter(({ exerciseId }) => here.includes(exerciseId)).map(({ sessionId }) => sessionId));
  const trains = (e: T) => !muscle || e.primaryMuscles.includes(muscle);

  const favorite = take(favorites.map((id) => proposed(byId.get(id))));
  const lately = done.map(({ exerciseId, sessionId }) => ({ exercise: proposed(byId.get(exerciseId)), sessionId }));
  const together = take(lately.filter(({ sessionId }) => beside.has(sessionId)).map(({ exercise }) => exercise));
  const recent = take(
    lately.map(({ exercise }) => exercise),
    MOST_RECENT,
  );
  const common = take(
    exercises.filter((e) => proposed(e) && trains(e) && stapleRank(e.id) !== null).sort((a, b) => stapleRank(a.id)! - stapleRank(b.id)!),
    muscle ? Infinity : MOST_COMMON,
  );
  const byName = [...exercises].sort(
    (a, b) => Number(trains(b)) - Number(trains(a)) || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1),
  );
  const all: Shelf<T>[] = [
    { kind: "favorite", exercises: favorite },
    { kind: "together", exercises: together },
    { kind: "recent", exercises: recent },
    { kind: "common", exercises: common },
    { kind: "others", exercises: take(byName) },
  ];
  return all.filter((shelf) => shelf.exercises.length > 0);
}

/** The cardio Exercises to choose from: those done before, newest first, then the common ones, then the rest by name. */
export function cardioChoices<T extends LibraryExercise & { movementPattern: string }>(
  exercises: readonly T[],
  done: readonly string[],
): T[] {
  const place = (e: T) => {
    const lately = done.indexOf(e.id);
    return lately >= 0 ? lately - done.length : (stapleRank(e.id) ?? Infinity);
  };
  return exercises
    .filter((e) => e.movementPattern === "cardio")
    .map((e) => ({ e, at: place(e) }))
    .sort((a, b) => (a.at === b.at ? (a.e.name < b.e.name ? -1 : 1) : a.at - b.at))
    .map(({ e }) => e);
}
