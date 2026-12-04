import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { enrichmentProblems } from "../domain/exercise-enrichment";
import { createAppDataApi } from "./api";
import { createTestAppDataApi, migrateToLatest, openTestDatabase } from "./testing";

describe("app data API settings", () => {
  it("has no weight unit before one is chosen", () => {
    expect(createAppDataApi(openTestDatabase()).getWeightUnit()).toBeNull();
  });

  it("stores and replaces the weight unit", () => {
    const api = createAppDataApi(openTestDatabase());
    api.setWeightUnit("lb");
    expect(api.getWeightUnit()).toBe("lb");
    api.setWeightUnit("kg");
    expect(api.getWeightUnit()).toBe("kg");
  });

  it("keeps the unit when reopened on the same database", () => {
    const db = openTestDatabase();
    createAppDataApi(db).setWeightUnit("lb");
    expect(createAppDataApi(db).getWeightUnit()).toBe("lb");
  });
});

describe("migrations", () => {
  it("upgrades a populated version-0 database to the latest schema", () => {
    const db = openTestDatabase({ version: 0 });
    db.run(sql`CREATE TABLE seed (id integer PRIMARY KEY, name text)`);
    db.run(sql`INSERT INTO seed (id, name) VALUES (1, 'bench press')`);

    migrateToLatest(db);

    expect(db.all(sql`SELECT id, name FROM seed`)).toEqual([{ id: 1, name: "bench press" }]);
    const api = createAppDataApi(db);
    expect(api.getWeightUnit()).toBeNull();
    api.setWeightUnit("lb");
    expect(api.getWeightUnit()).toBe("lb");
  });
});

describe("app data API Exercise library", () => {
  const api = createTestAppDataApi();

  it("bundles the full free-exercise-db set", () => {
    expect(api.listExercises().length).toBeGreaterThan(800);
  });

  it("gives every bundled Exercise a valid Movement Pattern, Equipment categories, Load Type and cues", () => {
    const bad = api.listExercises().flatMap((e) => enrichmentProblems(e).map((p) => `${e.id}: ${p}`));
    expect(bad).toEqual([]);
  });

  it("searches by name and filters by muscle and equipment", () => {
    const hits = api.listExercises({ search: "squat", muscle: "quadriceps", equipment: "barbell" });
    expect(hits.length).toBeGreaterThan(0);
    for (const e of hits) {
      expect(e.name.toLowerCase()).toContain("squat");
      expect(e.equipment).toBe("barbell");
    }
  });

  it("opens an Exercise with instructions and muscles, or null when unknown", () => {
    const first = api.listExercises()[0];
    const detail = api.getExercise(first.id);
    expect(detail?.instructions.length).toBeGreaterThan(0);
    expect(detail?.primaryMuscles.length).toBeGreaterThan(0);
    expect(api.getExercise("nope")).toBeNull();
  });

  it("offers filter options", () => {
    const options = api.getExerciseFilterOptions();
    expect(options.muscles).toContain("chest");
    expect(options.equipment).toContain("barbell");
  });
});
