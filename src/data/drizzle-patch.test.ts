import { Column, entityKind, is, SQL, sql, Table } from "drizzle-orm";
import { alias, SQLiteColumn } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import * as schema from "./schema";

/** Counts how often a type's kind is read: Drizzle's own `is` reads it for each class it walks, on every call. */
const countingType = () => {
  let reads = 0;
  class Unrelated {
    readonly own = true;
    static get [entityKind]() {
      reads++;
      return "Unrelated";
    }
  }
  return { Unrelated, reads: () => reads };
};

describe("the patched drizzle-orm `is` (patches/)", () => {
  it("answers as Drizzle's own does", () => {
    const { settings } = schema;
    expect(is(settings, Table)).toBe(true);
    expect(is(settings.id, Column)).toBe(true);
    expect(is(settings.id, SQLiteColumn)).toBe(true);
    expect(is(settings.id, SQL)).toBe(false);
    expect(is(alias(settings, "other").id, Column)).toBe(true);
    expect(is(sql`1`, SQL)).toBe(true);
    expect(is(sql`1`, Table)).toBe(false);
    for (const value of [null, undefined, 1, "a"]) expect(is(value, SQL)).toBe(false);
  });

  it("remembers the answer: a Drizzle upgrade that drops the patch makes every query several times slower", () => {
    const { Unrelated, reads } = countingType();
    is(sql`1`, Unrelated);
    const first = reads();
    for (let i = 0; i < 100; i++) is(sql`${i}`, Unrelated);
    expect(first).toBeGreaterThan(0);
    expect(reads()).toBe(first);
  });
});
