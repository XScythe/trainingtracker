/**
 * What importing a parsed Lyfta export records: which Sessions are new, which have every Exercise name known, and the
 * Set Logs and Cardio Logs their rows become.
 */
import type { CardioLogInput } from "./cardio-log";
import type { LoadType } from "./exercise-enrichment";
import { kg } from "./units";
import type { SourceRow } from "./import-source";
import type { LyftaExport, LyftaRow, LyftaSession } from "./lyfta";
import type { SetLogInput } from "./set-log";
import { measured, measureFor, type Measure } from "./set-prescription";

export interface ImportableExercise {
  id: string;
  name: string;
  loadType: LoadType;
  /** Its rows become Cardio Logs rather than Set Logs. */
  cardio: boolean;
  custom: boolean;
}

interface ImportedExercise {
  exerciseId: string;
  /** The Exercise's Load Type, or the one its sets were logged in when the Exercise counts something else. */
  loadType: LoadType;
  /** Shared with its adjacent neighbours in the Superset; null for a single Exercise. */
  supersetId: string | null;
  setLogs: (SetLogInput & { source: SourceRow })[];
}

export interface ImportedSession {
  title: string;
  /** The start time as the export writes it, which recognises the Session when it is imported again. */
  sourceStartedAt: string;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Epoch milliseconds. */
  endedAt: number;
  exercises: ImportedExercise[];
  cardioLogs: (CardioLogInput & { exerciseId: string; source: SourceRow })[];
}

export interface ImportSummary {
  imported: number;
  /** Sessions left out because one with the same start time and title is already recorded. */
  duplicates: number;
  /** Sessions left out because an Exercise name in them is not known yet. */
  waitingForReview: number;
  warnings: string[];
}

/** An exercise name no Exercise Mapping or Exercise carries, to be reviewed. */
export interface UnmatchedName {
  name: string;
  /** How many Sessions wait for it. */
  waitingSessions: number;
}

export interface LyftaImportPlan {
  sessions: ImportedSession[];
  summary: ImportSummary;
  /** The Sessions left out for review, as parsed, oldest first: what to plan again once names are confirmed. */
  waiting: LyftaSession[];
  /** The names they wait for, the one most Sessions wait for first. */
  unmatched: UnmatchedName[];
  /** What exact names meant (name to Exercise id), to plan `waiting` again with. */
  exactNames: ReadonlyMap<string, string>;
}

export interface LyftaImportInput {
  parsed: LyftaExport;
  exercises: readonly ImportableExercise[];
  /** The remembered Exercise Mappings of this Import Source: its Exercise name to an Exercise id. */
  mappings: ReadonlyMap<string, string>;
  /** The Sessions already recorded; `sourceStartedAt` is null for one that was not imported. */
  existing: readonly { title: string; startedAt: number; sourceStartedAt: string | null }[];
  /**
   * The `exactNames` of the export's first plan, when its waiting Sessions are planned again. They then replace the
   * names of `exercises`, so that an Exercise created or renamed during the review settles no name by itself.
   */
  exactNames?: ReadonlyMap<string, string> | undefined;
  newId: () => string;
}

const counted = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const was = (n: number) => (n === 1 ? "was" : "were");

/** Warnings gathered per cause, so a cause hit by many rows is said once with how many. */
function warningTally() {
  const tally = new Map<string, { n: number; say: (n: number) => string }>();
  return {
    add(cause: string, say: (n: number) => string, n = 1) {
      tally.set(cause, { n: (tally.get(cause)?.n ?? 0) + n, say });
    },
    warnings: () => [...tally.values()].map(({ n, say }) => say(n)),
  };
}

type Warnings = ReturnType<typeof warningTally>;

const amountIn = (row: LyftaRow, measure: Measure) => ({ reps: row.reps, seconds: row.seconds, km: row.distanceKm })[measure];

/**
 * The Load Type a row is recorded under: the Exercise's, or, when the row has nothing in what that counts, the one that
 * counts what it does have, so the set is kept as logged. Null when the row records no reps, time or distance.
 */
function loggedAs(row: LyftaRow, loadType: LoadType): LoadType | null {
  if (amountIn(row, measureFor(loadType)) !== null) return loadType;
  if (row.reps !== null) return row.weightKg ? "external" : "bodyweight";
  if (row.seconds !== null) return "time";
  return row.distanceKm === null ? null : "distance";
}

interface MatchedRow {
  row: LyftaRow;
  exercise: ImportableExercise;
}

/** What a row becomes, which decides what is said of a Set Type the app does not know. */
type Destination = "set" | "Cardio Log";

function warnUnknownSetType({ unknownSetType: unknown }: LyftaRow, destination: Destination, warnings: Warnings) {
  if (unknown === null) return;
  const outcome = destination === "set" ? "imported as working" : "imported without it, as a Cardio Log has none";
  warnings.add(`type ${destination} ${unknown}`, (n) => `Unknown Set Type "${unknown}": ${counted(n, destination)} ${was(n)} ${outcome}.`);
}

interface StrengthSet {
  exerciseId: string;
  loadType: LoadType;
  supersetId: string | null;
  setLog: SetLogInput;
  source: SourceRow;
}

function strengthSet({ row, exercise }: MatchedRow, source: SourceRow, warnings: Warnings): StrengthSet | null {
  const name = row.exerciseName;
  const loadType = loggedAs(row, exercise.loadType);
  if (loadType === null) {
    warnings.add(`empty ${name}`, (n) => `${name}: ${counted(n, "row")} had no reps, time or distance and ${was(n)} left out.`);
    return null;
  }
  const measure = measureFor(loadType);
  const expected = measureFor(exercise.loadType);
  if (measure !== expected) {
    warnings.add(
      `measure ${name} ${measure}`,
      (n) => `${name}: ${counted(n, "set")} ${was(n)} logged in ${measure}, not ${expected}, and kept as logged.`,
    );
  }
  // An external-weight set needs a load; the other Load Types have none when none was entered.
  if (row.weightKg === null && loadType === "external") {
    warnings.add(`weight ${name}`, (n) => `${name}: ${counted(n, "set")} had no weight and ${was(n)} imported as 0 kg.`);
  }
  warnUnknownSetType(row, "set", warnings);
  return {
    exerciseId: exercise.id,
    loadType,
    supersetId: row.supersetId,
    source,
    setLog: {
      setType: row.setType,
      ...measured(measure, { amount: amountIn(row, measure)! }),
      loadKg: row.weightKg ?? (loadType === "external" ? kg(0) : null),
      rir: null,
      // The export records no side, so a unilateral Exercise's imported sets have none.
      side: null,
    },
  };
}

/**
 * The Session's Exercises in order. Sets of an Exercise on consecutive rows are one; all the sets of a Superset id are
 * gathered where the first of them is, one Exercise each, so a Superset's Exercises are adjacent however its rows
 * alternate. This is the app's grouping: each Set Log's `source` keeps the export's.
 */
function exercisesOf(sets: readonly (StrengthSet & { afterCardio: boolean })[], newId: () => string): ImportedExercise[] {
  const same = (a: { exerciseId: string; loadType: LoadType }, b: { exerciseId: string; loadType: LoadType }) =>
    a.exerciseId === b.exerciseId && a.loadType === b.loadType;
  const blocks: { supersetId: string | null; exercises: ImportedExercise[] }[] = [];
  let previous: StrengthSet | undefined;
  for (const set of sets) {
    const { exerciseId, loadType, supersetId, setLog, source, afterCardio } = set;
    // Outside a Superset, only the set just before can be continued; its block is then the last one.
    const continues = !afterCardio && previous?.supersetId === null && same(previous, set);
    let block = supersetId === null ? (continues ? blocks.at(-1) : undefined) : blocks.find((b) => b.supersetId === supersetId);
    previous = set;
    if (!block) {
      block = { supersetId, exercises: [] };
      blocks.push(block);
    }
    let exercise = block.exercises.find((e) => same(e, set));
    if (!exercise) {
      exercise = { exerciseId, loadType, supersetId: null, setLogs: [] };
      block.exercises.push(exercise);
    }
    exercise.setLogs.push({ ...setLog, source });
  }
  return blocks.flatMap(({ supersetId, exercises }) => {
    if (supersetId === null || exercises.length < 2) return exercises;
    const id = newId();
    return exercises.map((e) => ({ ...e, supersetId: id }));
  });
}

function sessionOf(
  { title, sourceStartedAt, startedAt, endedAt }: LyftaSession,
  rows: readonly MatchedRow[],
  warnings: Warnings,
  newId: () => string,
): ImportedSession | null {
  const sets: (StrengthSet & { afterCardio: boolean })[] = [];
  const cardioLogs: ImportedSession["cardioLogs"] = [];
  let afterCardio = false;
  for (const [ordinal, matched] of rows.entries()) {
    const { row, exercise } = matched;
    const source = { ordinal, supersetId: row.supersetId };
    if (!exercise.cardio) {
      const set = strengthSet(matched, source, warnings);
      if (!set) continue;
      sets.push({ ...set, afterCardio });
      afterCardio = false;
    } else if (row.seconds === null) {
      const name = row.exerciseName;
      warnings.add(`cardio ${name}`, (n) => `${name}: ${counted(n, "row")} had no time for a Cardio Log and ${was(n)} left out.`);
    } else {
      warnings.add("intensity", (n) => `Lyfta records no intensity: ${counted(n, "Cardio Log")} ${was(n)} imported as moderate.`);
      warnUnknownSetType(row, "Cardio Log", warnings);
      const log = { durationSeconds: row.seconds, distanceKm: row.distanceKm, intensity: "moderate" as const };
      cardioLogs.push({ exerciseId: exercise.id, ...log, source });
      afterCardio = true;
    }
  }
  if (sets.length === 0 && cardioLogs.length === 0) return null;
  return { title, sourceStartedAt, startedAt, endedAt, exercises: exercisesOf(sets, newId), cardioLogs };
}

/**
 * What tells a recorded Session from another: an imported one the start time its export wrote, which the phone's time
 * zone does not change; one recorded in the app, its start instant.
 */
const recordedKey = (title: string, start: { sourceStartedAt: string } | { startedAt: number }) =>
  "sourceStartedAt" in start ? `source ${start.sourceStartedAt}\n${title}` : `instant ${start.startedAt}\n${title}`;

const unmatchedNames = (sessionsOfName: ReadonlyMap<string, number>): UnmatchedName[] =>
  [...sessionsOfName]
    .map(([name, waitingSessions]) => ({ name, waitingSessions }))
    .sort((a, b) => b.waitingSessions - a.waitingSessions || a.name.localeCompare(b.name));

/**
 * The Sessions to record, oldest first, with the summary to show. A Session is imported only when every Exercise name
 * in it is known, by a remembered Exercise Mapping or else the exact name of an Exercise (a Custom Exercise first),
 * as the library had it when the export was first planned.
 * A name merely close to an Exercise's is never enough: its Sessions wait until it is confirmed.
 */
export function planLyftaImport(input: LyftaImportInput): LyftaImportPlan {
  const { parsed, exercises, mappings, existing, newId } = input;
  const byId = new Map(exercises.map((e) => [e.id, e]));
  // Custom Exercises last, so each takes the name over a bundled Exercise of the same name.
  const exactNames =
    input.exactNames ?? new Map([...exercises].sort((a, b) => Number(a.custom) - Number(b.custom)).map((e) => [e.name.trim(), e.id]));
  const match = (name: string) => byId.get(mappings.get(name) ?? "") ?? byId.get(exactNames.get(name) ?? "");
  const recorded = new Set(
    existing.map(({ title, startedAt, sourceStartedAt }) =>
      recordedKey(title, sourceStartedAt === null ? { startedAt } : { sourceStartedAt }),
    ),
  );
  const warnings = warningTally();
  const { skippedRows } = parsed;
  if (skippedRows > 0) {
    warnings.add("skipped", (n) => `${counted(n, "row")} had no date or Exercise name and ${was(n)} left out.`, skippedRows);
  }

  const sessions: ImportedSession[] = [];
  let duplicates = 0;
  const waiting: LyftaSession[] = [];
  const unmatched = new Map<string, number>();
  let empty = 0;
  for (const exported of parsed.sessions) {
    const source = { ...exported, title: exported.title || "Freestyle" };
    const { title, startedAt, sourceStartedAt } = source;
    if (recorded.has(recordedKey(title, { sourceStartedAt })) || recorded.has(recordedKey(title, { startedAt }))) {
      duplicates++;
      continue;
    }
    const rows = source.rows.flatMap((row) => {
      const exercise = match(row.exerciseName);
      return exercise ? [{ row, exercise }] : [];
    });
    if (rows.length < source.rows.length) {
      waiting.push(exported);
      for (const name of new Set(source.rows.filter((row) => !match(row.exerciseName)).map((row) => row.exerciseName))) {
        unmatched.set(name, (unmatched.get(name) ?? 0) + 1);
      }
      continue;
    }
    const session = sessionOf(source, rows, warnings, newId);
    if (session) sessions.push(session);
    else empty++;
  }
  const emptyWarning = empty > 0 ? [`${counted(empty, "Session")} had nothing to import.`] : [];
  return {
    sessions,
    summary: {
      imported: sessions.length,
      duplicates,
      waitingForReview: waiting.length,
      warnings: [...warnings.warnings(), ...emptyWarning],
    },
    waiting,
    unmatched: unmatchedNames(unmatched),
    exactNames,
  };
}
