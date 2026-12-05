import { describe, expect, it } from "vitest";
import { applyMetadata, equipmentCategoriesFor, metadataChanges, metadataProblems, type ExerciseMetadata } from "./exercise-metadata";

const metadata: ExerciseMetadata = {
  name: "Bench Press",
  movementPattern: "horizontal push",
  primaryMuscles: ["chest"],
  secondaryMuscles: ["triceps", "shoulders"],
  equipment: "barbell",
  loadType: "external",
  unilateral: false,
  notes: "",
};

describe("Equipment categories of a library Equipment tag", () => {
  it.each([
    ["barbell", ["barbell"]],
    ["e-z curl bar", ["barbell"]],
    ["dumbbell", ["dumbbell"]],
    ["kettlebells", ["kettlebell"]],
    ["machine", ["machine"]],
    ["cable", ["cable"]],
    ["bands", ["band"]],
    ["medicine ball", ["ball"]],
    ["exercise ball", ["ball"]],
    ["foam roll", ["other"]],
    ["other", ["other"]],
    ["pull-up bar", ["pull-up bar"]],
    ["body only", ["bodyweight"]],
    [null, ["bodyweight"]],
    ["landmine", ["other"]],
  ])("%s needs %j", (tag, categories) => {
    expect(equipmentCategoriesFor(tag)).toEqual(categories);
  });
});

describe("metadata problems", () => {
  it("accepts complete metadata", () => {
    expect(metadataProblems(metadata)).toEqual([]);
  });

  it("needs a name, a known Movement Pattern and Load Type, and a primary muscle", () => {
    expect(
      metadataProblems({ ...metadata, name: " ", movementPattern: "dance" as never, loadType: "reps" as never, primaryMuscles: [] }),
    ).toEqual(["no name", "unknown movement pattern: dance", "unknown load type: reps", "no primary muscle"]);
  });
});

describe("metadata changes", () => {
  it("keeps only the fields that differ, comparing muscle lists by content", () => {
    expect(metadataChanges(metadata, { ...metadata, primaryMuscles: ["chest"], notes: "Flat bench", unilateral: true })).toEqual({
      notes: "Flat bench",
      unilateral: true,
    });
    expect(metadataChanges(metadata, { ...metadata, secondaryMuscles: ["triceps"] })).toEqual({ secondaryMuscles: ["triceps"] });
    expect(metadataChanges(metadata, { ...metadata })).toEqual({});
  });
});

describe("applying metadata to an Exercise", () => {
  const exercise = {
    ...metadata,
    id: "bench",
    equipment: "e-z curl bar",
    equipmentCategories: ["barbell", "other"] as const,
    barTags: ["barbell", "e-z curl bar"],
  };

  it("replaces the given fields and keeps the Exercise's own Equipment categories when its Equipment is unchanged", () => {
    expect(applyMetadata(exercise, { name: "Floor Press", primaryMuscles: ["triceps"] })).toEqual({
      ...exercise,
      name: "Floor Press",
      primaryMuscles: ["triceps"],
    });
    expect(applyMetadata(exercise, { equipment: "e-z curl bar" })).toEqual(exercise);
  });

  it("derives Equipment categories from changed Equipment and drops the bar tags", () => {
    const { barTags: _, ...rest } = exercise;
    expect(applyMetadata(exercise, { equipment: "dumbbell" })).toEqual({
      ...rest,
      equipment: "dumbbell",
      equipmentCategories: ["dumbbell"],
    });
  });
});
