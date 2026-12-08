/**
 * What importing a parsed Lyfta export records: which Sessions are new, which have every Exercise name known, and the
 * Set Logs and Cardio Logs their rows become.
 */
import type { CardioLogInput } from "./cardio-log";
import type { LoadType } from "./exercise-enrichment";
import type { LyftaExport, LyftaRow, LyftaSession } from "./lyfta";
import type { SetLogInput } from "./set-log";
import { measureFor, type Measure } from "./set-prescription";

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
  setLogs: SetLogInput[];
}

export interface ImportedSession {
  title: string;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Epoch milliseconds. */
  endedAt: number;
  exercises: ImportedExercise[];
  cardioLogs: (CardioLogInput & { exerciseId: string })[];
}

export interface ImportSummary {
  imported: number;
  /** Sessions left out because one with the same start time and title is already recorded. */
  duplicates: number;
  /** Sessions left out because an Exercise name in them is not known yet. */
  waitingForReview: number;
  warnings: string[];
}

export interface LyftaImportInput {
  parsed: LyftaExport;
  exercises: readonly ImportableExercise[];
  /** The remembered Exercise Mappings of this Import Source: its Exercise name to an Exercise id. */
  mappings: ReadonlyMap<string, string>;
  /** The Sessions already recorded. */
  existing: readonly { title: string; startedAt: number }[];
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

interface StrengthSet {
  exerciseId: string;
  loadType: LoadType;
  supersetId: string | null;
  setLog: SetLogInput;
}

function strengthSet({ row, exercise }: MatchedRow, warnings: Warnings): StrengthSet | null {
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
  const unknown = row.unknownSetType;
  if (unknown !== null) {
    warnings.add(`type ${unknown}`, (n) => `Unknown Set Type "${unknown}": ${counted(n, "set")} ${was(n)} imported as working.`);
  }
  return {
    exerciseId: exercise.id,
    loadType,
    supersetId: row.supersetId,
    setLog: {
      setType: row.setType,
      measure,
      amount: amountIn(row, measure)!,
      loadKg: row.weightKg ?? (loadType === "external" ? 0 : null),
      rir: null,
      // The export records no side, so a unilateral Exercise's imported sets have none.
      side: null,
    },
  };
}

/**
 * The Session's Exercises in order. Consecutive sets of an Exercise are one; all the sets of a Superset id are gathered
 * where the first of them is, one Exercise each, so a Superset's Exercises are adjacent however its rows alternate.
 */
function exercisesOf(sets: readonly StrengthSet[], newId: () => string): ImportedExercise[] {
  const same = (a: { exerciseId: string; loadType: LoadType }, b: { exerciseId: string; loadType: LoadType }) =>
    a.exerciseId === b.exerciseId && a.loadType === b.loadType;
  const blocks: { supersetId: string | null; exercises: ImportedExercise[] }[] = [];
  for (const { exerciseId, loadType, supersetId, setLog } of sets) {
    let block = supersetId === null ? blocks.at(-1) : blocks.find((b) => b.supersetId === supersetId);
    const joins = block?.supersetId === supersetId && (supersetId !== null || same(block.exercises[0], { exerciseId, loadType }));
    if (!block || !joins) {
      block = { supersetId, exercises: [] };
      blocks.push(block);
    }
    let exercise = block.exercises.find((e) => same(e, { exerciseId, loadType }));
    if (!exercise) {
      exercise = { exerciseId, loadType, supersetId: null, setLogs: [] };
      block.exercises.push(exercise);
    }
    exercise.setLogs.push(setLog);
  }
  return blocks.flatMap(({ supersetId, exercises }) => {
    if (supersetId === null || exercises.length < 2) return exercises;
    const id = newId();
    return exercises.map((e) => ({ ...e, supersetId: id }));
  });
}

function sessionOf(
  { title, startedAt, endedAt }: LyftaSession,
  rows: readonly MatchedRow[],
  warnings: Warnings,
  newId: () => string,
): ImportedSession | null {
  const sets: StrengthSet[] = [];
  const cardioLogs: ImportedSession["cardioLogs"] = [];
  for (const matched of rows) {
    const { row, exercise } = matched;
    if (!exercise.cardio) {
      const set = strengthSet(matched, warnings);
      if (set) sets.push(set);
    } else if (row.seconds === null) {
      const name = row.exerciseName;
      warnings.add(`cardio ${name}`, (n) => `${name}: ${counted(n, "row")} had no time for a Cardio Log and ${was(n)} left out.`);
    } else {
      warnings.add("intensity", (n) => `Lyfta records no intensity: ${counted(n, "Cardio Log")} ${was(n)} imported as moderate.`);
      cardioLogs.push({ exerciseId: exercise.id, durationSeconds: row.seconds, distanceKm: row.distanceKm, intensity: "moderate" });
    }
  }
  if (sets.length === 0 && cardioLogs.length === 0) return null;
  return { title, startedAt, endedAt, exercises: exercisesOf(sets, newId), cardioLogs };
}

const sessionKey = ({ title, startedAt }: { title: string; startedAt: number }) => `${startedAt}\n${title}`;

/**
 * The Sessions to record, oldest first, with the summary to show. A Session is imported only when every Exercise name
 * in it is known, by a remembered Exercise Mapping or else the exact name of an Exercise (a Custom Exercise first).
 */
export function planLyftaImport({ parsed, exercises, mappings, existing, newId }: LyftaImportInput): {
  sessions: ImportedSession[];
  summary: ImportSummary;
} {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  // Custom Exercises last, so each takes the name over a bundled Exercise of the same name.
  const byName = new Map([...exercises].sort((a, b) => Number(a.custom) - Number(b.custom)).map((e) => [e.name.trim(), e]));
  const match = (name: string) => byId.get(mappings.get(name) ?? "") ?? byName.get(name);
  const recorded = new Set(existing.map(sessionKey));
  const warnings = warningTally();
  const { skippedRows } = parsed;
  if (skippedRows > 0) {
    warnings.add("skipped", (n) => `${counted(n, "row")} had no date or Exercise name and ${was(n)} left out.`, skippedRows);
  }

  const sessions: ImportedSession[] = [];
  let duplicates = 0;
  let waitingForReview = 0;
  let empty = 0;
  for (const exported of parsed.sessions) {
    const source = { ...exported, title: exported.title || "Freestyle" };
    if (recorded.has(sessionKey(source))) {
      duplicates++;
      continue;
    }
    const rows = source.rows.flatMap((row) => {
      const exercise = match(row.exerciseName);
      return exercise ? [{ row, exercise }] : [];
    });
    if (rows.length < source.rows.length) {
      waitingForReview++;
      continue;
    }
    const session = sessionOf(source, rows, warnings, newId);
    if (session) sessions.push(session);
    else empty++;
  }
  const emptyWarning = empty > 0 ? [`${counted(empty, "Session")} had nothing to import.`] : [];
  return {
    sessions,
    summary: { imported: sessions.length, duplicates, waitingForReview, warnings: [...warnings.warnings(), ...emptyWarning] },
  };
}
