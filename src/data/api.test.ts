import { sql } from "drizzle-orm";
import { presetSettings } from "../domain/gym-profile";
import { describe, expect, it } from "vitest";
import { enrichmentProblems, type MovementPattern } from "../domain/exercise-enrichment";
import { createAppDataApi } from "./api";
import { createTestAppDataApi, migrateToLatest, openTestDatabase, setWeightUnitAtOldVersion } from "./testing";
import { kg } from "../domain/units";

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

describe("default rest setting", () => {
  it("is 90 seconds until changed, and keeps the unit when it changes", () => {
    const api = createAppDataApi(openTestDatabase());
    expect(api.getDefaultRestSeconds()).toBe(90);
    api.setWeightUnit("lb");
    api.setDefaultRestSeconds(120);
    expect(api.getDefaultRestSeconds()).toBe(120);
    expect(api.getWeightUnit()).toBe("lb");
  });

  it("is kept when the weight unit is set afterwards and when the database is reopened", () => {
    const db = openTestDatabase();
    const api = createAppDataApi(db);
    api.setDefaultRestSeconds(45);
    api.setWeightUnit("kg");
    expect(createAppDataApi(db).getDefaultRestSeconds()).toBe(45);
  });

  it("can be zero, which starts no timer, but not negative or fractional", () => {
    const api = createAppDataApi(openTestDatabase());
    api.setDefaultRestSeconds(0);
    expect(api.getDefaultRestSeconds()).toBe(0);
    expect(() => api.setDefaultRestSeconds(-15)).toThrow(RangeError);
    expect(() => api.setDefaultRestSeconds(1.5)).toThrow(RangeError);
    expect(api.getDefaultRestSeconds()).toBe(0);
  });

  it("migrates a database holding settings and keeps them", () => {
    const db = openTestDatabase({ version: 7 });
    setWeightUnitAtOldVersion(db, "lb");
    migrateToLatest(db);
    const api = createAppDataApi(db);
    expect(api.getWeightUnit()).toBe("lb");
    expect(api.getDefaultRestSeconds()).toBe(90);
  });
});

describe("migrations", () => {
  it("keeps a rest that was running, and turns every Rest Timer switch on", () => {
    const db = openTestDatabase({ version: 14 });
    setWeightUnitAtOldVersion(db, "kg");
    db.run(sql`INSERT INTO sessions (id, title, started_at, rest_ends_at) VALUES ('s1', 'Freestyle', 1000, 90000)`);
    db.run(sql`INSERT INTO sessions (id, title, started_at, ended_at) VALUES ('s0', 'Freestyle', 100, 500)`);
    migrateToLatest(db);

    const api = createAppDataApi(db);
    expect(api.getSession("s1")!.rest).toMatchObject({ endsAt: 90_000, reason: null });
    expect(api.getSession("s0")!.rest).toBeNull();
    expect(api.getRestSettings()).toEqual({ adaptRest: true, restVibration: true, restSound: true });
    api.setRestSettings({ adaptRest: false });
    expect(api.getRestSettings()).toEqual({ adaptRest: false, restVibration: true, restSound: true });
    expect(api.getWeightUnit()).toBe("kg");
  });

  it("upgrades a populated version-0 database to the latest schema", () => {
    const db = openTestDatabase({ version: 0 });
    db.run(sql`CREATE TABLE seed (id integer PRIMARY KEY, name text)`);
    db.run(sql`INSERT INTO seed (id, name) VALUES (1, 'bench press')`);

    migrateToLatest(db);

    // internals-ok: a migration test checks that a populated table survives; the data API exposes no `seed` table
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

const ex = (
  id: string,
  equipment: string | null,
  { primaryMuscles = [], movementPattern = "isolation" }: { primaryMuscles?: string[]; movementPattern?: MovementPattern } = {},
) => ({
  id,
  name: id,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles,
  secondaryMuscles: [] as string[],
  instructions: [] as string[],
  movementPattern,
  equipmentCategories: [] as never[],
  loadType: "external" as const,
  unilateral: false,
  cues: [] as string[],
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
    api.updateGymProfile(a.id, { ...settings(), name: "Renamed", plates: [{ weightKg: kg(5), pairs: 2 }] });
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
    const api = createAppDataApi(db, [ex("curl", "dumbbell"), ex("squat", "barbell"), ex("plank", null)]);
    expect(api.listExercises({ activeGymProfileOnly: true })).toHaveLength(3);
    api.createGymProfile(settings());
    expect(api.listExercises({ activeGymProfileOnly: true }).map((e) => e.id)).toEqual(["curl", "plank"]);
    expect(api.listExercises().map((e) => e.id)).toEqual(["curl", "squat", "plank"]);
  });

  it("lists Alternatives supported by the active Gym Profile, by every library Equipment when none is active, and none for an unknown Exercise", () => {
    const biceps = { primaryMuscles: ["biceps"] };
    const api = createAppDataApi(openTestDatabase(), [
      ex("curl", "dumbbell", biceps),
      ex("cable curl", "cable", biceps),
      ex("chin-up", null, { ...biceps, movementPattern: "vertical pull" }),
      ex("plank", null, { primaryMuscles: ["abdominals"] }),
    ]);
    const ids = (a: { samePattern: { id: string }[]; sameMuscles: { id: string }[] }) => ({
      samePattern: a.samePattern.map((e) => e.id),
      sameMuscles: a.sameMuscles.map((e) => e.id),
    });
    expect(api.getAlternatives("nope")).toEqual({ samePattern: [], sameMuscles: [] });
    expect(ids(api.getAlternatives("curl"))).toEqual({ samePattern: ["cable curl"], sameMuscles: ["cable curl", "chin-up"] });
    api.createGymProfile(settings());
    expect(ids(api.getAlternatives("curl"))).toEqual({ samePattern: [], sameMuscles: ["chin-up"] });
    expect(ids(api.getAlternatives("chin-up"))).toEqual({ samePattern: [], sameMuscles: ["curl"] });
  });

  it("migrates a database holding settings", () => {
    const db = openTestDatabase({ version: 1 });
    setWeightUnitAtOldVersion(db, "lb");
    migrateToLatest(db);
    const api = createAppDataApi(db);
    expect(api.getWeightUnit()).toBe("lb");
    expect(api.createGymProfile(settings()).active).toBe(true);
  });
});
