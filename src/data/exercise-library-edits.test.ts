import { describe, expect, it } from "vitest";
import type { MovementPattern } from "../domain/exercise-enrichment";
import { withListedEquipment, type ExerciseMetadata } from "../domain/exercise-metadata";
import { GYM_PROFILE_PRESETS, presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type BundledExercise, type CustomExerciseInput } from "./api";
import { migrateToLatest, openTestDatabase, setWeightUnitAtOldVersion } from "./testing";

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

describe("Favorite Exercises", () => {
  it("are remembered, once each, until taken back", () => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, library());
    api.setFavorite("curl", true);
    api.setFavorite("curl", true);
    const later = createAppDataApi(db, library());
    expect(later.getExercise("curl")?.favorite).toBe(true);
    expect(
      later
        .listExercises()
        .filter((e) => e.favorite)
        .map((e) => e.id),
    ).toEqual(["curl"]);
    later.setFavorite("curl", false);
    expect(later.getExercise("curl")?.favorite).toBe(false);
  });

  it("can be a Custom Exercise, and rejects an unknown one", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    const { id } = api.createCustomExercise({ ...custom(), photoUri: null });
    api.setFavorite(id, true);
    expect(api.getExercise(id)?.favorite).toBe(true);
    api.deleteCustomExercise(id);
    expect(api.getExercise(id)?.favorite).toBe(false);
    expect(() => api.setFavorite("nope", true)).toThrow(RangeError);
  });
});

const custom = (overrides: Partial<ExerciseMetadata> = {}): ExerciseMetadata => ({
  name: "Belt Squat Machine",
  movementPattern: "squat",
  primaryMuscles: ["quadriceps"],
  secondaryMuscles: ["glutes"],
  equipment: "machine",
  requiredEquipment: ["machine"],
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
      favorite: false,
    });
    expect(api.getExerciseImages(created.id)).toEqual([{ uri: "file:///photos/belt.jpg" }]);
    expect(api.createCustomExercise({ ...custom(), photoUri: null }).id).not.toBe(created.id);
  });

  it("appears in search, filters and filter options like a bundled Exercise", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    const created = api.createCustomExercise({
      ...custom({
        name: "Landmine Twist",
        movementPattern: "rotation",
        primaryMuscles: ["obliques"],
        equipment: "landmine",
        requiredEquipment: ["landmine"],
      }),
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
      ...custom({
        name: "Incline DB Curl",
        movementPattern: "isolation",
        primaryMuscles: ["biceps"],
        equipment: "dumbbell",
        requiredEquipment: ["dumbbell"],
      }),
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
    api.updateExercise(created.id, custom({ name: "Belt Squat", equipment: null, requiredEquipment: [], unilateral: true }));
    api.setExercisePhoto(created.id, null);
    api.resetExercise(created.id);

    expect(api.getExercise(created.id)).toMatchObject({
      name: "Belt Squat",
      equipment: null,
      requiredEquipment: [],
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
    requiredEquipment: ["barbell"],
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
      requiredEquipment: ["cable"],
    });
    const api = createAppDataApi(db, library());

    expect(api.getExercise("curl")).toMatchObject({
      name: "Seated Curl",
      primaryMuscles: ["biceps", "forearms"],
      equipment: "cable",
      requiredEquipment: ["cable"],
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

  it('are replaced by later edits, and "reset to original" restores the bundled data', () => {
    const api = createAppDataApi(openTestDatabase(), library());
    api.updateExercise("squat", corrected());
    api.updateExercise("squat", corrected({ unilateral: true }));
    expect(api.getExercise("squat")).toMatchObject({ primaryMuscles: ["quadriceps", "glutes"], unilateral: true, overridden: true });

    api.resetExercise("squat");

    expect(api.getExercise("squat")).toEqual({
      ...library()[3],
      requiredEquipment: ["barbell"],
      deleted: false,
      custom: false,
      overridden: false,
      excluded: false,
      favorite: false,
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

describe("the excluded filter", () => {
  const withBall = () => [...library(), bundled("ball slam", "medicine ball", ["abdominals"])];
  const excludeAll = (api: ReturnType<typeof createAppDataApi>) => {
    api.updateExercise("squat", { ...custom({ name: "squat" }), equipment: "exercise ball", requiredEquipment: ["exercise ball"] });
    const landmine = api.createCustomExercise({ ...custom({ equipment: "landmine", requiredEquipment: ["landmine"] }), photoUri: null });
    for (const id of ["cable curl", "squat", "ball slam", landmine.id]) api.excludeExercise(id);
    return ["cable curl", "squat", "ball slam", landmine.id];
  };

  it.each(GYM_PROFILE_PRESETS.map((p) => p.id))("lists every Excluded Exercise, whatever the active %s Gym Profile supports", (preset) => {
    const api = createAppDataApi(openTestDatabase(), withBall());
    api.createGymProfile(presetSettings(preset));
    const excluded = excludeAll(api);
    expect(ids(api.listExercises({ excluded: true, activeGymProfileOnly: true }))).toEqual(excluded);
    expect(ids(api.listExercises({ excluded: true, activeGymProfileOnly: true, search: "slam" }))).toEqual(["ball slam"]);
    expect(ids(api.listExercises({ activeGymProfileOnly: true })).filter((id) => excluded.includes(id))).toEqual([]);
  });

  it("keeps listing Exercises excluded under another Gym Profile after switching", () => {
    const api = createAppDataApi(openTestDatabase(), withBall());
    api.createGymProfile(presetSettings("commercial"));
    const excluded = excludeAll(api);
    const home = api.createGymProfile(presetSettings("home-dumbbells"));
    api.setActiveGymProfile(home.id);
    expect(ids(api.listExercises({ excluded: true, activeGymProfileOnly: true }))).toEqual(excluded);
  });
});

describe("Equipment requirements", () => {
  const incline = { ...bundled("incline curl", "barbell", ["biceps"]), equipmentCategories: ["barbell", "other"] } as BundledExercise;
  const scapular = { ...bundled("scapular", null, ["biceps"]), equipmentCategories: ["bodyweight", "pull-up bar"] } as BundledExercise;
  const withRequirements = () => [...library(), incline, scapular];
  const offered = (api: ReturnType<typeof createAppDataApi>) => ids(api.getAlternatives("curl").sameMuscles);

  it("show what each Exercise needs, including bars and Equipment its listed tag does not name", () => {
    const api = createAppDataApi(openTestDatabase(), withRequirements());
    expect(api.getExercise("incline curl")?.requiredEquipment).toEqual(["barbell", "other"]);
    expect(api.getExercise("scapular")?.requiredEquipment).toEqual(["pull-up bar"]);
    expect(api.getExercise("curl")?.requiredEquipment).toEqual(["dumbbell"]);
  });

  it("keep the bench when a correction switches the bar, and reset restores the original", () => {
    const api = createAppDataApi(openTestDatabase(), withRequirements());
    const profile = api.createGymProfile({ ...presetSettings("blank"), equipment: ["dumbbell", "e-z curl bar"] });
    api.updateExercise("incline curl", withListedEquipment(api.getExercise("incline curl")!, "e-z curl bar"));

    expect(api.getExercise("incline curl")).toMatchObject({ equipment: "e-z curl bar", requiredEquipment: ["e-z curl bar", "other"] });
    expect(offered(api)).not.toContain("incline curl");
    api.updateGymProfile(profile.id, { ...profile, equipment: ["dumbbell", "e-z curl bar", "other"] });
    expect(offered(api)).toContain("incline curl");

    api.resetExercise("incline curl");
    expect(api.getExercise("incline curl")).toMatchObject({
      equipment: "barbell",
      requiredEquipment: ["barbell", "other"],
      overridden: false,
    });
    expect(offered(api)).not.toContain("incline curl");
  });

  it("can be cleared, so a Scapular Pull-Up saved as needing nothing is offered without a pull-up bar", () => {
    const api = createAppDataApi(openTestDatabase(), withRequirements());
    api.createGymProfile(presetSettings("bodyweight"));
    expect(offered(api)).not.toContain("scapular");
    api.updateExercise("scapular", { ...api.getExercise("scapular")!, requiredEquipment: [] });
    expect(api.getExercise("scapular")).toMatchObject({ requiredEquipment: [], overridden: true });
    expect(offered(api)).toContain("scapular");
    api.resetExercise("scapular");
    expect(offered(api)).not.toContain("scapular");
  });

  it("are all offered when no Gym Profile is active, including Equipment no Exercise is listed under", () => {
    const api = createAppDataApi(openTestDatabase(), withRequirements());
    const sled = api.createCustomExercise({
      ...custom({ name: "Sled Curl", primaryMuscles: ["biceps"], equipment: null, requiredEquipment: ["sled"] }),
      photoUri: null,
    });
    expect(offered(api)).toEqual(expect.arrayContaining(["incline curl", "scapular", sled.id]));
  });

  it("let a Custom Exercise need several pieces of Equipment, kept after a reopen", () => {
    const db = openTestDatabase();
    const created = createAppDataApi(db, library()).createCustomExercise({
      ...custom({
        name: "Band-Assisted Pull-Up",
        primaryMuscles: ["biceps"],
        equipment: "bands",
        requiredEquipment: ["pull-up bar", "bands", "bands"],
      }),
      photoUri: null,
    });
    const api = createAppDataApi(db, library());
    expect(api.getExercise(created.id)).toMatchObject({
      requiredEquipment: ["bands", "pull-up bar"],
      equipmentCategories: ["band", "pull-up bar"],
    });
    const profile = api.createGymProfile({ ...presetSettings("blank"), equipment: ["bands"] });
    expect(offered(api)).not.toContain(created.id);
    api.updateGymProfile(profile.id, { ...profile, equipment: ["bands", "pull-up bar"] });
    expect(offered(api)).toContain(created.id);
  });
});

describe("the library under the active Gym Profile", () => {
  const incline = { ...bundled("incline curl", "barbell", ["biceps"]), equipmentCategories: ["barbell", "other"] } as BundledExercise;
  const scapular = { ...bundled("scapular", null, ["biceps"]), equipmentCategories: ["bodyweight", "pull-up bar"] } as BundledExercise;
  const pressdown = { ...bundled("pressdown", "machine", ["biceps"]), equipmentCategories: ["machine"] } as BundledExercise;
  const plank = { ...bundled("plank", "body only", ["biceps"]), equipmentCategories: ["bodyweight"] } as BundledExercise;
  const listed = (api: ReturnType<typeof createAppDataApi>) => ids(api.listExercises({ activeGymProfileOnly: true }));
  const make = () => createAppDataApi(openTestDatabase(), [...library(), incline, scapular, pressdown, plank]);
  const bandPullUp = (api: ReturnType<typeof createAppDataApi>) =>
    api.createCustomExercise({
      ...custom({
        name: "Band-Assisted Pull-Up",
        primaryMuscles: ["biceps"],
        equipment: "bands",
        requiredEquipment: ["bands", "pull-up bar"],
      }),
      photoUri: null,
    });

  it("hides a Custom Exercise until the profile has every piece of Equipment it needs", () => {
    const api = make();
    const pullUp = bandPullUp(api);
    const profile = api.createGymProfile({ ...presetSettings("blank"), equipment: ["bands"] });
    expect(listed(api)).not.toContain(pullUp.id);
    api.updateGymProfile(profile.id, { ...profile, equipment: ["bands", "pull-up bar"] });
    expect(listed(api)).toContain(pullUp.id);
  });

  it("hides a bundled Exercise until the profile has its bench, as listed and after a bar correction", () => {
    const api = make();
    const profile = api.createGymProfile({ ...presetSettings("blank"), equipment: ["barbell", "e-z curl bar"] });
    expect(listed(api)).not.toContain("incline curl");
    api.updateExercise("incline curl", withListedEquipment(api.getExercise("incline curl")!, "e-z curl bar"));
    expect(listed(api)).not.toContain("incline curl");
    api.updateGymProfile(profile.id, { ...profile, equipment: ["e-z curl bar", "other"] });
    expect(listed(api)).toContain("incline curl");
  });

  it("hides an Exercise listed under no Equipment that needs a pull-up bar", () => {
    const api = make();
    const profile = api.createGymProfile(presetSettings("bodyweight"));
    expect(listed(api)).not.toContain("scapular");
    expect(listed(api)).toContain("plank");
    api.updateGymProfile(profile.id, { ...profile, equipment: ["body only", "pull-up bar"] });
    expect(listed(api)).toContain("scapular");
  });

  it("shows an Exercise whose requirement was cleared, whatever Equipment it is listed under", () => {
    const api = make();
    api.createGymProfile(presetSettings("blank"));
    expect(listed(api)).not.toContain("pressdown");
    api.updateExercise("pressdown", { ...api.getExercise("pressdown")!, requiredEquipment: [] });
    expect(listed(api)).toContain("pressdown");
    const pullUp = bandPullUp(api);
    api.updateExercise(pullUp.id, { ...api.getExercise(pullUp.id)!, requiredEquipment: [] });
    expect(listed(api)).toContain(pullUp.id);
  });

  it("lists exactly the Exercises Alternatives may offer, for every preset", () => {
    const mismatches = GYM_PROFILE_PRESETS.filter((preset) => {
      const api = make();
      bandPullUp(api);
      api.updateExercise("incline curl", withListedEquipment(api.getExercise("incline curl")!, "e-z curl bar"));
      api.createGymProfile(presetSettings(preset.id));
      const offered = ids(api.getAlternatives("plank").sameMuscles).sort();
      const shown = listed(api).filter((id) => id !== "plank" && api.getExercise(id)!.primaryMuscles.includes("biceps"));
      return JSON.stringify(shown.sort()) !== JSON.stringify(offered);
    }).map((preset) => preset.id);
    expect(mismatches).toEqual([]);
  });

  it("still lists every Excluded Exercise in the restore view", () => {
    const api = make();
    const pullUp = bandPullUp(api);
    api.createGymProfile(presetSettings("blank"));
    for (const id of ["incline curl", "scapular", pullUp.id]) api.excludeExercise(id);
    expect(ids(api.listExercises({ excluded: true, activeGymProfileOnly: true })).sort()).toEqual(
      ["incline curl", "scapular", pullUp.id].sort(),
    );
  });
});

describe("migration to Excluded Exercises, Custom Exercises and overrides", () => {
  it("keeps a populated database's settings and Gym Profiles", () => {
    const db = openTestDatabase({ version: 2 });
    const before = createAppDataApi(db, library());
    setWeightUnitAtOldVersion(db, "lb");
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

describe("One Exercise by its id", () => {
  it("is the same as its row in the library, whatever was changed", () => {
    const api = createAppDataApi(openTestDatabase(), library());
    const kept = api.createCustomExercise({ ...custom(), photoUri: null });
    const excluded = api.createCustomExercise({ ...custom({ name: "Sled Push" }), photoUri: null });
    api.updateExercise("curl", { ...api.getExercise("curl")!, name: "Dumbbell Curl", requiredEquipment: ["dumbbell", "flat bench"] });
    api.updateExercise("squat", { ...api.getExercise("squat")!, unilateral: true });
    for (const id of ["cable curl", "squat", excluded.id]) api.excludeExercise(id);

    const rows = [...api.listExercises(), ...api.listExercises({ excluded: true })];
    expect(new Set(ids(rows))).toEqual(new Set(["curl", "cable curl", "hammer curl", "squat", kept.id, excluded.id]));
    for (const row of rows) expect(api.getExercise(row.id)).toEqual(row);
    expect(api.getExercise("no such Exercise")).toBeNull();
  });
});

describe("deleting a Custom Exercise", () => {
  const sled = {
    name: "Sled",
    movementPattern: "squat",
    primaryMuscles: ["quadriceps"],
    secondaryMuscles: [],
    equipment: "sled",
    requiredEquipment: ["sled"],
    loadType: "external",
    unilateral: false,
    notes: "",
    photoUri: null,
  } satisfies CustomExerciseInput;
  const setup = () => {
    const api = createAppDataApi(openTestDatabase(), library());
    const { id } = api.createCustomExercise(sled);
    return { api, id };
  };

  it("offers it nowhere any more, not even among the Excluded", () => {
    const { api, id } = setup();
    api.excludeExercise(id);
    api.deleteCustomExercise(id);
    expect(ids(api.listExercises())).not.toContain(id);
    expect(api.listExercises({ excluded: true })).toEqual([]);
    expect(ids(api.getAlternatives("squat").samePattern)).toEqual([]);
    expect(api.getExerciseFilterOptions().equipment).not.toContain("sled");
    expect(ids([...api.suggestExercisesFor(["Sled"]).values()].flatMap((all) => all.map(({ exercise }) => exercise)))).not.toContain(id);
    const session = api.startSession();
    expect(() => api.addSessionExercise(session.id, id)).toThrow("Excluded");
  });

  it("keeps its name in the Sessions it was done in, and what it is", () => {
    const { api, id } = setup();
    const session = api.startSession();
    api.addSessionExercise(session.id, id);
    api.deleteCustomExercise(id);
    expect(api.getSession(session.id)!.exercises[0]).toMatchObject({ exerciseId: id, exerciseName: "Sled", loadType: "external" });
    expect(api.getExercise(id)).toMatchObject({ name: "Sled", deleted: true });
  });

  it("takes it out of the Workout Templates that have it, and undoes a Superset it leaves with one", () => {
    const { api, id } = setup();
    const program = api.createProgram({ name: "P", goalProfile: "Hypertrophy" });
    const [legs, arms, other] = ["Legs", "Arms", "Other"].map((name) => api.addWorkoutTemplate(program.id, name));
    const squat = api.addExerciseSlot(legs.id, "squat");
    const slot = api.addExerciseSlot(legs.id, id);
    api.addExerciseSlot(legs.id, id);
    api.groupSuperset(legs.id, [squat.id, slot.id]);
    api.addExerciseSlot(arms.id, id);
    api.addExerciseSlot(other.id, "curl");
    expect(api.listTemplatesWith(id)).toEqual(["Legs", "Arms"]);
    api.deleteCustomExercise(id);
    expect(api.listTemplatesWith(id)).toEqual([]);
    expect(api.listExerciseSlots(legs.id)).toMatchObject([{ exerciseId: "squat", supersetId: null }]);
    expect(api.listExerciseSlots(arms.id)).toEqual([]);
    expect(api.listExerciseSlots(other.id)).toHaveLength(1);
  });

  it("forgets what an import's name meant", () => {
    const { api, id } = setup();
    api.rememberExerciseMapping("lyfta", "My sled", id);
    api.rememberExerciseMapping("lyfta", "My squat", "squat");
    api.deleteCustomExercise(id);
    expect(api.listExerciseMappings().map(({ name }) => name)).toEqual(["My squat"]);
    expect(() => api.rememberExerciseMapping("lyfta", "My sled", id)).toThrow("no Exercise");
  });

  it("is for the user's own only", () => {
    const { api } = setup();
    expect(() => api.deleteCustomExercise("squat")).toThrow("only a Custom Exercise");
    expect(() => api.deleteCustomExercise("gone")).toThrow("no Exercise");
  });
});
