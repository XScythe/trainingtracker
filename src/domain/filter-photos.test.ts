import fs from "node:fs";
import { describe, expect, it } from "vitest";
import enrichments from "../../assets/exercise-enrichment.json";
import library from "../../assets/free-exercise-db/exercises.json";
import { libraryFilterOptions } from "./exercise-library";
import { requiredEquipmentOf } from "./exercise-metadata";
import { EQUIPMENT_PHOTOS, MUSCLE_PHOTOS, type FilterPhoto } from "./filter-photos";
import { PULL_UP_BAR } from "./gym-profile";

const { muscles, equipment } = libraryFilterOptions(library);
const exercise = (id: string) => library.find((e) => e.id === id);
const missing = (photos: readonly FilterPhoto[]) =>
  photos
    .map(({ exerciseId, position }) => `assets/free-exercise-db/images/${exerciseId}/${position}.jpg`)
    .filter((file) => !fs.existsSync(file));

describe("the photos of the filters", () => {
  it("has one that exists for each muscle, of an Exercise that trains it first of all", () => {
    expect(Object.keys(MUSCLE_PHOTOS).sort()).toEqual(muscles);
    expect(missing(Object.values(MUSCLE_PHOTOS))).toEqual([]);
    for (const [muscle, { exerciseId }] of Object.entries(MUSCLE_PHOTOS)) expect(exercise(exerciseId)?.primaryMuscles).toContain(muscle);
  });

  it("has one that exists for each kind of Equipment, of an Exercise done with it", () => {
    // The library lists nothing under a pull-up bar; a Custom Exercise can be.
    expect(Object.keys(EQUIPMENT_PHOTOS).sort()).toEqual([...equipment, PULL_UP_BAR].sort());
    expect(missing(Object.values(EQUIPMENT_PHOTOS))).toEqual([]);
    for (const tag of equipment) expect(exercise(EQUIPMENT_PHOTOS[tag].exerciseId)?.equipment).toBe(tag);
    const { exerciseId } = EQUIPMENT_PHOTOS[PULL_UP_BAR];
    expect(requiredEquipmentOf({ equipment: null, ...enrichments[exerciseId as keyof typeof enrichments] })).toContain(PULL_UP_BAR);
  });
});
