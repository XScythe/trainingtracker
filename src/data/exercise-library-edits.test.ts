import { describe, expect, it } from "vitest";
import type { MovementPattern } from "../domain/exercise-enrichment";
import type { ExerciseMetadata } from "../domain/exercise-metadata";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type BundledExercise } from "./api";
import { migrateToLatest, openTestDatabase } from "./testing";

const bundled = (
  id: string,
  equipment: string | null,
  primaryMuscles: string[],
  movementPattern: MovementPattern = "isolation",
): BundledExercise => ({
  id,
  name: id,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles,
  secondaryMuscles: [],
  instructions: ["Do it."],
  movementPattern,
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: ["Brace"],
});

const library = () => [
  bundled("curl", "dumbbell", ["biceps"]),
  bundled("cable curl", "cable", ["biceps"]),
  bundled("hammer curl", "dumbbell", ["biceps"]),
  bundled("squat", "barbell", ["quadriceps"], "squat"),
];

const ids = (list: { id: string }[]) => list.map((e) => e.id);

describe("Excluded Exercises", () => {
  it("never appears in Alternatives, and leaves the library for the excluded filter", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    api.excludeExercise("cable curl");

    expect(ids(api.getAlternatives("curl").samePattern)).toEqual([]);
    expect(ids(api.getAlternatives("curl").sameMuscles)).toEqual(["hammer curl"]);
    expect(ids(api.listExercises())).toEqual(["curl", "hammer curl", "squat"]);
    expect(ids(api.listExercises({ excluded: true }))).toEqual(["cable curl"]);
    expect(api.getExercise("cable curl")?.excluded).toBe(true);
    expect(api.getExercise("curl")?.excluded).toBe(false);
  });

  it("is restored from the excluded filter", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    api.excludeExercise("cable curl");
    api.restoreExercise("cable curl");

    expect(ids(api.getAlternatives("curl").samePattern)).toEqual(["cable curl"]);
    expect(ids(api.listExercises({ excluded: true }))).toEqual([]);
    expect(api.getExercise("cable curl")?.excluded).toBe(false);
  });

  it("still has its own Alternatives, filtered by the active Gym Profile", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    api.excludeExercise("curl");
    api.createGymProfile(presetSettings("home-dumbbells"));
    expect(ids(api.getAlternatives("curl").sameMuscles)).toEqual(["hammer curl"]);
  });

  it("is remembered when the database is reopened, and excluding twice is harmless", () => {
    const db = openTestDatabase();
    createAppDataApi(db, library()).excludeExercise("squat");
    createAppDataApi(db, library()).excludeExercise("squat");
    expect(ids(createAppDataApi(db, library()).listExercises({ excluded: true }))).toEqual(["squat"]);
  });

  it("rejects an unknown Exercise", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    expect(() => api.excludeExercise("nope")).toThrow(RangeError);
  });
});

const custom = (overrides: Partial<ExerciseMetadata> = {}): ExerciseMetadata => ({
  name: "Belt Squat Machine",
  movementPattern: "squat",
  primaryMuscles: ["quadriceps"],
  secondaryMuscles: ["glutes"],
  equipment: "machine",
  loadType: "external",
  unilateral: false,
  notes: "Pin on 4",
  ...overrides,
});

describe("Custom Exercises", () => {
  it("is created with its metadata, notes and photo, under a fresh id", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    const created = api.createCustomExercise({ ...custom(), photoUri: "file:///photos/belt.jpg" });

    expect(created.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(api.getExercise(created.id)).toMatchObject({
      name: "Belt Squat Machine",
      movementPattern: "squat",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: ["glutes"],
      equipment: "machine",
      equipmentCategories: ["machine"],
      loadType: "external",
      unilateral: false,
      notes: "Pin on 4",
      photoUri: "file:///photos/belt.jpg",
      custom: true,
      excluded: false,
    });
    expect(api.getExerciseImages(created.id)).toEqual([{ uri: "file:///photos/belt.jpg" }]);
    expect(api.createCustomExercise({ ...custom(), photoUri: null }).id).not.toBe(created.id);
  });

  it("appears in search, filters and filter options like a bundled Exercise", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    const created = api.createCustomExercise({
      ...custom({ name: "Landmine Twist", movementPattern: "rotation", primaryMuscles: ["obliques"], equipment: "landmine" }),
      photoUri: null,
    });

    expect(ids(api.listExercises({ search: "twist" }))).toEqual([created.id]);
    expect(ids(api.listExercises({ muscle: "obliques" }))).toEqual([created.id]);
    expect(ids(api.listExercises({ equipment: "landmine" }))).toEqual([created.id]);
    expect(api.getExerciseFilterOptions().muscles).toContain("obliques");
    expect(api.getExerciseFilterOptions().equipment).toContain("landmine");
    expect(api.getExercise("curl")?.custom).toBe(false);
  });

  it("is offered as an Alternative and has Alternatives, limited to the active Gym Profile", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    const db = api.createCustomExercise({
      ...custom({ name: "Incline DB Curl", movementPattern: "isolation", primaryMuscles: ["biceps"], equipment: "dumbbell" }),
      photoUri: null,
    });
    const machine = api.createCustomExercise({
      ...custom({ name: "Preacher Machine", movementPattern: "isolation", primaryMuscles: ["biceps"], equipment: "machine" }),
      photoUri: null,
    });

    expect(ids(api.getAlternatives("cable curl").samePattern)).toEqual(["curl", "hammer curl", db.id, machine.id]);
    // Both Custom Exercises list glutes as a secondary muscle, so they rank above the bundled curls.
    expect(ids(api.getAlternatives(machine.id).samePattern)).toEqual([db.id, "cable curl", "curl", "hammer curl"]);
    api.createGymProfile(presetSettings("home-dumbbells"));
    expect(ids(api.getAlternatives("curl").sameMuscles)).toEqual(["hammer curl", db.id]);
  });

  it("can be excluded and restored", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    const created = api.createCustomExercise({ ...custom(), photoUri: null });
    api.excludeExercise(created.id);
    expect(ids(api.listExercises({ excluded: true }))).toEqual([created.id]);
    api.restoreExercise(created.id);
    expect(ids(api.listExercises({ search: "belt" }))).toEqual([created.id]);
  });

  it("is edited in place, and reset leaves it unchanged", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    const created = api.createCustomExercise({ ...custom(), photoUri: "file:///a.jpg" });
    api.updateExercise(created.id, custom({ name: "Belt Squat", equipment: null, unilateral: true }));
    api.setExercisePhoto(created.id, null);
    api.resetExercise(created.id);

    expect(api.getExercise(created.id)).toMatchObject({
      name: "Belt Squat",
      equipment: null,
      equipmentCategories: ["bodyweight"],
      unilateral: true,
      photoUri: null,
      overridden: false,
    });
    expect(api.getExerciseImages(created.id)).toEqual([]);
  });

  it("rejects metadata without a name or a primary muscle", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    expect(() => api.createCustomExercise({ ...custom({ name: "  " }), photoUri: null })).toThrow(RangeError);
    expect(() => api.createCustomExercise({ ...custom({ primaryMuscles: [] }), photoUri: null })).toThrow(RangeError);
    expect(api.listExercises()).toHaveLength(4);
  });

  it("trims its name and keeps it after the database is reopened", () => {
    const db = openTestDatabase();
    const created = createAppDataApi(db, library()).createCustomExercise({ ...custom({ name: "  Sled Push " }), photoUri: null });
    expect(createAppDataApi(db, library()).getExercise(created.id)?.name).toBe("Sled Push");
  });
});

describe("edits to a bundled Exercise", () => {
  const corrected = (overrides: Partial<ExerciseMetadata> = {}): ExerciseMetadata => ({
    name: "squat",
    movementPattern: "squat",
    primaryMuscles: ["quadriceps", "glutes"],
    secondaryMuscles: ["hamstrings"],
    equipment: "barbell",
    loadType: "external",
    unilateral: false,
    notes: "High bar",
    ...overrides,
  });

  it("are stored as user overrides, used by search, filters and Alternatives, and survive a reopen", () => {
    const db = openTestDatabase();
    createAppDataApi(db, library()).updateExercise("curl", {
      ...corrected(),
      name: "Seated Curl",
      movementPattern: "isolation",
      primaryMuscles: ["biceps", "forearms"],
      equipment: "cable",
    });
    const api = createAppDataApi(db, library());

    expect(api.getExercise("curl")).toMatchObject({
      name: "Seated Curl",
      primaryMuscles: ["biceps", "forearms"],
      equipment: "cable",
      equipmentCategories: ["cable"],
      notes: "High bar",
      overridden: true,
      custom: false,
      instructions: ["Do it."],
      cues: ["Brace"],
    });
    expect(ids(api.listExercises({ search: "seated" }))).toEqual(["curl"]);
    expect(ids(api.listExercises({ muscle: "forearms" }))).toEqual(["curl"]);
    expect(ids(api.getAlternatives("cable curl").samePattern)).toEqual(["hammer curl"]);
  });

  it("are replaced by later edits, and \"reset to original\" restores the bundled data", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    api.updateExercise("squat", corrected());
    api.updateExercise("squat", corrected({ unilateral: true }));
    expect(api.getExercise("squat")).toMatchObject({ primaryMuscles: ["quadriceps", "glutes"], unilateral: true, overridden: true });

    api.resetExercise("squat");

    expect(api.getExercise("squat")).toEqual({
      ...library()[3],
      custom: false,
      overridden: false,
      excluded: false,
      notes: "",
      photoUri: null,
    });
  });

  it("that match the bundled data leave no override", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    api.updateExercise("squat", corrected());
    api.updateExercise("squat", corrected({ primaryMuscles: ["quadriceps"], secondaryMuscles: [], notes: "" }));
    expect(api.getExercise("squat")?.overridden).toBe(false);
  });

  it("keep the Exercise's exclusion", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    api.excludeExercise("squat");
    api.updateExercise("squat", corrected());
    api.resetExercise("squat");
    expect(ids(api.listExercises({ excluded: true }))).toEqual(["squat"]);
  });

  it("are validated, and a bundled Exercise has no photo to set", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    expect(() => api.updateExercise("squat", corrected({ primaryMuscles: [] }))).toThrow(RangeError);
    expect(() => api.updateExercise("nope", corrected())).toThrow(RangeError);
    expect(() => api.resetExercise("nope")).toThrow(RangeError);
    expect(() => api.setExercisePhoto("squat", "file:///x.jpg")).toThrow(RangeError);
    expect(api.getExercise("squat")?.overridden).toBe(false);
  });
});

describe("migration to Excluded Exercises, Custom Exercises and overrides", () => {
  it("keeps a populated database's settings and Gym Profiles", () => {
    const db = openTestDatabase({ version: 2 });
    const before = createAppDataApi(db, library());
    before.setWeightUnit("lb");
    const profile = before.createGymProfile(presetSettings("home-dumbbells"));

    migrateToLatest(db);

    const api = createAppDataApi(db, library());
    expect(api.getWeightUnit()).toBe("lb");
    expect(api.getActiveGymProfile()).toEqual(profile);
    api.excludeExercise("curl");
    api.updateExercise("squat", { ...custom(), name: "squat" });
    const created = api.createCustomExercise({ ...custom(), photoUri: null });
    expect(ids(api.listExercises({ excluded: true }))).toEqual(["curl"]);
    expect(api.getExercise("squat")?.overridden).toBe(true);
    expect(api.getExercise(created.id)?.custom).toBe(true);
  });
});
