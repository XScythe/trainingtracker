import { describe, expect, it } from "vitest";
import { filterExercises, libraryFilterOptions, type LibraryExercise } from "./exercise-library";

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
