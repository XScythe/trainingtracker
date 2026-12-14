import { asc, eq, sql } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { bodyWeightKgOn, weighInProblems, type WeighInInput } from "../domain/trend-weight";
import type { Kg } from "../domain/units";
import { randomUuid } from "./ids";
import * as schema from "./schema";

type Database = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

/** One recorded body weight measurement, in kg, with its date and time. */
export interface WeighIn extends WeighInInput {
  id: string;
}

export interface WeighInApi {
  /** Every Weigh-in, oldest first. */
  listWeighIns(): WeighIn[];
  getWeighIn(id: string): WeighIn | null;
  /** Never one of no weight or dated after today. */
  addWeighIn(input: WeighInInput): WeighIn;
  updateWeighIn(id: string, input: WeighInInput): void;
  deleteWeighIn(id: string): void;
  /** The body weight on the day of `time`, from the latest Weigh-in on or before it; null before the first. */
  getBodyWeightKg(time: number): Kg | null;
}

const valid = ({ weightKg, recordedAt }: WeighInInput): WeighInInput => {
  const problems = weighInProblems({ weightKg, recordedAt }, Date.now());
  if (problems.length > 0) throw new RangeError(`invalid Weigh-in: ${problems.join(", ")}`);
  return { weightKg, recordedAt };
};

export function createWeighInApi(db: Database): WeighInApi {
  const listWeighIns = (): WeighIn[] =>
    db
      .select()
      .from(schema.weighIns)
      .orderBy(asc(schema.weighIns.recordedAt), asc(sql`rowid`))
      .all();
  const getWeighIn = (id: string): WeighIn | null => db.select().from(schema.weighIns).where(eq(schema.weighIns.id, id)).get() ?? null;
  const assertExists = (id: string) => {
    if (!getWeighIn(id)) throw new RangeError(`no Weigh-in ${id}`);
  };
  return {
    listWeighIns,
    getWeighIn,
    addWeighIn(input) {
      return db
        .insert(schema.weighIns)
        .values({ ...valid(input), id: randomUuid() })
        .returning()
        .get();
    },
    updateWeighIn(id, input) {
      assertExists(id);
      db.update(schema.weighIns).set(valid(input)).where(eq(schema.weighIns.id, id)).run();
    },
    deleteWeighIn(id) {
      assertExists(id);
      db.delete(schema.weighIns).where(eq(schema.weighIns.id, id)).run();
    },
    getBodyWeightKg: (time) => bodyWeightKgOn(listWeighIns(), time),
  };
}
