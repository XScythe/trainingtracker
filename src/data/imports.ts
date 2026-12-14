import { and, asc, eq } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { LoadType, MovementPattern } from "../domain/exercise-enrichment";
import type { ImportSource, SourceRow } from "../domain/import-source";
import { parseLyftaExport, type LyftaExport, type LyftaSession } from "../domain/lyfta";
import { planLyftaImport, type ImportedSession, type ImportSummary, type UnmatchedName } from "../domain/lyfta-import";
import { randomUuid } from "./ids";
import * as schema from "./schema";

type Database = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

/** What an import did, with what still waits for review. */
export interface ImportResult extends ImportSummary {
  /** The names to review, the one most Sessions wait for first. */
  unmatched: UnmatchedName[];
  /** The Sessions waiting for them, for `resumeLyftaImport`. */
  waiting: LyftaSession[];
  /** What exact names meant when the file was picked, for `resumeLyftaImport`. */
  exactNames: ReadonlyMap<string, string>;
}

export interface ExerciseMapping {
  source: ImportSource;
  /** The exercise name as the Import Source writes it. */
  name: string;
  exerciseId: string;
  /** The Exercise's current name; null if the Exercise no longer exists. */
  exerciseName: string | null;
}

export interface ImportApi {
  /**
   * Records the Sessions of a Lyfta xlsx export as finished freestyle Sessions, all at once or none. A Session already
   * recorded (same title, and start time as the export writes it, whatever the phone's time zone) is skipped; one with an
   * exercise name that matches no Exercise Mapping and no Exercise's exact name is left for review. Throws a RangeError, with a message for the user, for another file.
   */
  importLyftaExport(bytes: Uint8Array): ImportResult;
  /**
   * Records the Sessions `previous` left waiting whose names are all known by now, the same way, and returns what has
   * become of the whole export so far. A name that matched no Exercise when the file was picked is known only by an
   * Exercise Mapping, and one that matched keeps its Exercise: creating or renaming an Exercise meanwhile settles nothing.
   */
  resumeLyftaImport(previous: ImportResult): ImportResult;
  /** Remembers which Exercise an Import Source's exercise name means, replacing what it meant before. */
  rememberExerciseMapping(source: ImportSource, name: string, exerciseId: string): void;
  /** The remembered Exercise Mappings, by name. */
  listExerciseMappings(): ExerciseMapping[];
}

/** What the import module needs from the rest of the app data API. */
export interface ImportDependencies {
  exercises(): { id: string; name: string; loadType: LoadType; movementPattern: MovementPattern; custom: boolean }[];
}

const sourceColumns = ({ ordinal, supersetId }: SourceRow) => ({ sourceOrdinal: ordinal, sourceSupersetId: supersetId });

function insertSession(db: Pick<Database, "insert">, { exercises, cardioLogs, ...session }: ImportedSession) {
  const sessionId = randomUuid();
  // The export records no time per set, so each is recorded as of its Session's start.
  const recordedAt = session.startedAt;
  db.insert(schema.sessions)
    .values({ ...session, id: sessionId })
    .run();
  for (const [position, { exerciseId, loadType, supersetId, setLogs }] of exercises.entries()) {
    const sessionExerciseId = randomUuid();
    db.insert(schema.sessionExercises)
      // Its sets have no side, so it is recorded as not unilateral whatever the Exercise is.
      .values({ id: sessionExerciseId, sessionId, position, exerciseId, loadType, supersetId, unilateral: false })
      .run();
    for (const [setPosition, { source, ...setLog }] of setLogs.entries()) {
      db.insert(schema.setLogs)
        .values({ ...setLog, ...sourceColumns(source), id: randomUuid(), sessionExerciseId, position: setPosition, recordedAt })
        .run();
    }
  }
  for (const [position, { source, ...cardioLog }] of cardioLogs.entries()) {
    db.insert(schema.cardioLogs)
      .values({ ...cardioLog, ...sourceColumns(source), id: randomUuid(), sessionId, position, recordedAt })
      .run();
  }
}

export function createImportApi(db: Database, deps: ImportDependencies): ImportApi {
  const listExerciseMappings = (): ExerciseMapping[] => {
    const names = new Map(deps.exercises().map((e) => [e.id, e.name]));
    return db
      .select()
      .from(schema.exerciseMappings)
      .orderBy(asc(schema.exerciseMappings.name))
      .all()
      .map((m) => ({ ...m, exerciseName: names.get(m.exerciseId) ?? null }));
  };
  const record = (parsed: LyftaExport, firstExactNames?: ReadonlyMap<string, string>): ImportResult => {
    const { sessions, summary, waiting, unmatched, exactNames } = planLyftaImport({
      parsed,
      exactNames: firstExactNames,
      exercises: deps.exercises().map(({ movementPattern, ...e }) => ({ ...e, cardio: movementPattern === "cardio" })),
      mappings: new Map(
        listExerciseMappings()
          .filter((m) => m.source === "lyfta")
          .map((m) => [m.name, m.exerciseId]),
      ),
      existing: db
        .select({
          title: schema.sessions.title,
          startedAt: schema.sessions.startedAt,
          sourceStartedAt: schema.sessions.sourceStartedAt,
        })
        .from(schema.sessions)
        .all(),
      newId: randomUuid,
    });
    db.transaction((tx) => {
      for (const session of sessions) insertSession(tx, session);
    });
    return { ...summary, waiting, unmatched, exactNames };
  };
  return {
    importLyftaExport: (bytes) => record(parseLyftaExport(bytes)),
    resumeLyftaImport(previous) {
      // Only the waiting Sessions, so what the first pass said of the export is not said again.
      const now = record({ sessions: previous.waiting, skippedRows: 0 }, previous.exactNames);
      return {
        ...now,
        imported: previous.imported + now.imported,
        duplicates: previous.duplicates + now.duplicates,
        warnings: [...previous.warnings, ...now.warnings],
      };
    },
    rememberExerciseMapping(source, name, exerciseId) {
      if (!deps.exercises().some((e) => e.id === exerciseId)) throw new RangeError(`no Exercise ${exerciseId}`);
      const mapping = schema.exerciseMappings;
      db.transaction((tx) => {
        tx.delete(mapping)
          .where(and(eq(mapping.source, source), eq(mapping.name, name)))
          .run();
        tx.insert(mapping).values({ source, name, exerciseId }).run();
      });
    },
    listExerciseMappings,
  };
}
