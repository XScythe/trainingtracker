import { describe, expect, it } from "vitest";
import { cardioChoices, filterExercises, libraryFilterOptions, musclesByUse, shelves, type LibraryExercise } from "./exercise-library";

const ex = (over: Partial<LibraryExercise>): LibraryExercise => ({
  id: "x",
  name: "X",
  equipment: null,
  primaryMuscles: [],
  secondaryMuscles: [],
  instructions: [],
  ...over,
});

const squat = ex({
  id: "squat",
  name: "Barbell Squat",
  equipment: "barbell",
  primaryMuscles: ["quadriceps"],
  secondaryMuscles: ["glutes"],
});
const curl = ex({ id: "curl", name: "Dumbbell Curl", equipment: "dumbbell", primaryMuscles: ["biceps"] });
const pushup = ex({ id: "pushup", name: "Push-Up", equipment: "body only", primaryMuscles: ["chest"], secondaryMuscles: ["triceps"] });
const all = [squat, curl, pushup];

describe("filterExercises", () => {
  it("returns everything with no filters", () => {
    expect(filterExercises(all, {})).toEqual(all);
  });
  it("searches names case-insensitively and ignoring surrounding space", () => {
    expect(filterExercises(all, { search: "  CURL " })).toEqual([curl]);
  });
  it("filters by primary or secondary muscle", () => {
    expect(filterExercises(all, { muscle: "glutes" })).toEqual([squat]);
    expect(filterExercises(all, { muscle: "chest" })).toEqual([pushup]);
  });
  it("filters by equipment", () => {
    expect(filterExercises(all, { equipment: "dumbbell" })).toEqual([curl]);
  });
  it("combines filters", () => {
    expect(filterExercises(all, { search: "up", muscle: "triceps", equipment: "body only" })).toEqual([pushup]);
    expect(filterExercises(all, { search: "squat", equipment: "dumbbell" })).toEqual([]);
  });
});

describe("libraryFilterOptions", () => {
  it("lists distinct sorted muscles and equipment, skipping missing equipment", () => {
    const options = libraryFilterOptions([...all, ex({ id: "n", name: "N" })]);
    expect(options.muscles).toEqual(["biceps", "chest", "glutes", "quadriceps", "triceps"]);
    expect(options.equipment).toEqual(["barbell", "body only", "dumbbell"]);
  });
});

describe("shelves", () => {
  const of = (id: string, muscle: string, more: { helps?: string[]; movementPattern?: string } = {}) => ({
    ...ex({ id, name: id.replaceAll("_", " "), primaryMuscles: [muscle], secondaryMuscles: more.helps ?? [] }),
    movementPattern: more.movementPattern ?? "isolation",
  });
  const library = [
    of("Aerial_Twist", "abdominals"),
    of("Barbell_Curl", "biceps"),
    of("Barbell_Squat", "quadriceps"),
    of("Cable_Press", "chest", { helps: ["triceps"] }),
    of("Dumbbell_Bicep_Curl", "biceps"),
    of("Running_Treadmill", "quadriceps", { movementPattern: "cardio" }),
    of("Triceps_Pushdown", "triceps"),
    of("Zottman_Twist", "biceps"),
  ];
  const shown = (options?: Parameters<typeof shelves>[1], exercises = library) =>
    Object.fromEntries(shelves(exercises, options).map(({ kind, exercises: of_ }) => [kind, of_.map((e) => e.id)]));
  const done = [
    { exerciseId: "Zottman_Twist", sessionId: "s3" },
    { exerciseId: "Aerial_Twist", sessionId: "s2" },
    { exerciseId: "Barbell_Squat", sessionId: "s2" },
    { exerciseId: "Gone", sessionId: "s1" },
  ];

  it("begin with the common ones for someone who has done nothing, then everything by name", () => {
    expect(shown()).toEqual({
      common: ["Barbell_Squat", "Dumbbell_Bicep_Curl", "Triceps_Pushdown", "Barbell_Curl"],
      others: ["Aerial_Twist", "Cable_Press", "Running_Treadmill", "Zottman_Twist"],
    });
  });

  it("put what was done lately first, newest first, each Exercise once", () => {
    const { recent, common, others } = shown({ done });
    expect(recent).toEqual(["Zottman_Twist", "Aerial_Twist", "Barbell_Squat"]);
    expect(common).not.toContain("Barbell_Squat");
    expect(others).toEqual(["Cable_Press", "Running_Treadmill"]);
  });

  it("put before that what was done beside the Exercises here already, which are proposed no more", () => {
    const { together, recent, others } = shown({ done, here: ["Aerial_Twist"] });
    expect(together).toEqual(["Barbell_Squat"]);
    expect(recent).toEqual(["Zottman_Twist"]);
    expect(others).toContain("Aerial_Twist");
  });

  it("begin with the favorites, but for one that is here already", () => {
    const { favorite, recent } = shown({ done, favorites: ["Aerial_Twist", "Cable_Press"], here: ["Cable_Press"] });
    expect(favorite).toEqual(["Aerial_Twist"]);
    expect(recent).toEqual(["Zottman_Twist", "Barbell_Squat"]);
    expect(shelves(library, { done, favorites: ["Aerial_Twist"] })[0]?.kind).toBe("favorite");
  });

  it("propose at most five done lately", () => {
    const many = Array.from({ length: 7 }, (_, i) => of(`Move_${i}`, "calves"));
    const { recent, others } = shown({ done: many.map((e, i) => ({ exerciseId: e.id, sessionId: `s${i}` })) }, many);
    expect(recent).toHaveLength(5);
    expect(others).toEqual(["Move_5", "Move_6"]);
  });

  it("never propose cardio, which is recorded as a Cardio Log", () => {
    const { recent, others } = shown({ done: [{ exerciseId: "Running_Treadmill", sessionId: "s1" }] });
    expect(recent).toBeUndefined();
    expect(others).toContain("Running_Treadmill");
  });

  it("put what trains the chosen muscle before what it only helps in", () => {
    const forTriceps = filterExercises(library, { muscle: "triceps" });
    expect(shown({ muscle: "triceps" }, [...forTriceps, of("Zebra_Kickback", "triceps")])).toEqual({
      common: ["Triceps_Pushdown"],
      others: ["Zebra_Kickback", "Cable_Press"],
    });
  });
});

describe("cardioChoices", () => {
  const cardio = (id: string) => ({ ...ex({ id, name: id }), movementPattern: "cardio" });
  it("lists only cardio: done before first, then the common ones, then by name", () => {
    const every = [
      cardio("Skating"),
      cardio("Rowing_Stationary"),
      cardio("Hill_Walk"),
      cardio("Running_Treadmill"),
      { ...squat, movementPattern: "squat" },
    ];
    const ids = (done: string[]) => cardioChoices(every, done).map((e) => e.id);
    expect(ids([])).toEqual(["Running_Treadmill", "Rowing_Stationary", "Hill_Walk", "Skating"]);
    expect(ids(["Skating", "Rowing_Stationary"])).toEqual(["Skating", "Rowing_Stationary", "Running_Treadmill", "Hill_Walk"]);
  });
});

describe("musclesByUse", () => {
  it("puts the muscles of the common Exercises first, then the others by name", () => {
    const of = (id: string, primary: string[], secondary: string[] = []) =>
      ex({ id, primaryMuscles: primary, secondaryMuscles: secondary });
    expect(
      musclesByUse([of("x", ["adductors"], ["neck"]), of("Barbell_Curl", ["biceps"], ["forearms"]), of("Barbell_Squat", ["quadriceps"])]),
    ).toEqual(["quadriceps", "biceps", "adductors", "forearms", "neck"]);
  });
});
