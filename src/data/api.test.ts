import { sql } from "drizzle-orm";
import { presetSettings } from "../domain/gym-profile";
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

describe("Gym Profiles", () => {
  const settings = () => presetSettings("home-dumbbells");

  it("makes the first Gym Profile active and keeps exactly one active", () => {
    const api = createTestAppDataApi();
    expect(api.getActiveGymProfile()).toBeNull();
    const a = api.createGymProfile(settings());
    const b = api.createGymProfile({ ...settings(), name: "Away" });
    expect(api.getActiveGymProfile()?.id).toBe(a.id);
    api.setActiveGymProfile(b.id);
    expect(
      api
        .listGymProfiles()
        .filter((p) => p.active)
        .map((p) => p.id),
    ).toEqual([b.id]);
  });

  it("edits and duplicates", () => {
    const api = createTestAppDataApi();
    const a = api.createGymProfile(settings());
    api.updateGymProfile(a.id, { ...settings(), name: "Renamed", plates: [{ weightKg: 5, pairs: 2 }] });
    const copy = api.duplicateGymProfile(a.id);
    expect(copy.name).toBe("Renamed copy");
    expect(copy.plates).toEqual([{ weightKg: 5, pairs: 2 }]);
    expect(copy.active).toBe(false);
  });

  it("moves the active flag when the active one is deleted, and keeps the last", () => {
    const api = createTestAppDataApi();
    const a = api.createGymProfile(settings());
    const b = api.createGymProfile({ ...settings(), name: "Away" });
    api.deleteGymProfile(a.id);
    expect(api.getActiveGymProfile()?.id).toBe(b.id);
    expect(() => api.deleteGymProfile(b.id)).toThrow();
    expect(api.listGymProfiles()).toHaveLength(1);
  });

  it("filters the library by the active Gym Profile unless showing all", () => {
    const db = openTestDatabase();
    const ex = (id: string, equipment: string | null) => ({
      id,
      name: id,
      equipment,
      level: null,
      category: "strength",
      primaryMuscles: [],
      secondaryMuscles: [],
      instructions: [],
      movementPattern: "isolation" as const,
      equipmentCategories: [] as never[],
      loadType: "external" as const,
      unilateral: false,
      cues: [] as string[],
    });
    const api = createAppDataApi(db, [ex("curl", "dumbbell"), ex("squat", "barbell"), ex("plank", null)]);
    expect(api.listExercises({ activeGymProfileOnly: true })).toHaveLength(3);
    api.createGymProfile(settings());
    expect(api.listExercises({ activeGymProfileOnly: true }).map((e) => e.id)).toEqual(["curl", "plank"]);
    expect(api.listExercises().map((e) => e.id)).toEqual(["curl", "squat", "plank"]);
  });

  it("migrates a database holding settings", () => {
    const db = openTestDatabase({ version: 1 });
    createAppDataApi(db).setWeightUnit("lb");
    migrateToLatest(db);
    const api = createAppDataApi(db);
    expect(api.getWeightUnit()).toBe("lb");
    expect(api.createGymProfile(settings()).active).toBe(true);
  });
});
