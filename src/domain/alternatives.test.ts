import { describe, expect, it } from "vitest";
import bundledExercises from "../../assets/free-exercise-db/exercises.json";
import enrichments from "../../assets/exercise-enrichment.json";
import { alternativesFor, type AlternativeCandidate } from "./alternatives";
import { GYM_PROFILE_PRESETS, gymProfileEquipmentOptions } from "./gym-profile";

const ex = (id: string, over: Partial<AlternativeCandidate>): AlternativeCandidate => ({
  id,
  name: id,
  equipment: null,
  movementPattern: "horizontal push",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  ...over,
});

const bench = ex("barbell bench", { equipment: "barbell", secondaryMuscles: ["triceps", "shoulders"] });
const dbBench = ex("dumbbell bench", { equipment: "dumbbell", secondaryMuscles: ["triceps", "shoulders"] });
const machinePress = ex("machine press", { equipment: "machine", secondaryMuscles: ["triceps"] });
const pushUp = ex("push-up", { equipment: "body only", secondaryMuscles: ["triceps"], primaryMuscles: ["chest", "shoulders"] });
const inclineBarbell = ex("incline barbell", { equipment: "barbell" });
const fly = ex("fly", { equipment: "dumbbell", movementPattern: "isolation" });
const dips = ex("dips", { equipment: "body only", movementPattern: "vertical push", primaryMuscles: ["chest", "triceps"] });
const squat = ex("squat", { equipment: "barbell", movementPattern: "squat", primaryMuscles: ["quadriceps"] });
const library = [bench, dbBench, machinePress, pushUp, inclineBarbell, fly, dips, squat];
const everything = { equipment: ["barbell", "dumbbell", "machine", "body only"] };

describe("alternativesFor", () => {
  it("offers different-equipment same-pattern exercises, best match first", () => {
    const { samePattern } = alternativesFor(bench, library, everything);
    expect(samePattern.map((e) => e.id)).toEqual(["dumbbell bench", "machine press", "push-up"]);
  });
  it("offers other-pattern exercises with overlapping primary muscles as Same Muscles", () => {
    const { sameMuscles } = alternativesFor(bench, library, everything);
    expect(sameMuscles.map((e) => e.id)).toEqual(["dumbbell bench", "machine press", "fly", "incline barbell", "push-up", "dips"]);
  });
  it("includes same-equipment same-pattern exercises under Same Muscles, not Same Pattern", () => {
    const { samePattern, sameMuscles } = alternativesFor(bench, library, everything);
    expect(samePattern.map((e) => e.id)).not.toContain("incline barbell");
    expect(sameMuscles.map((e) => e.id)).toContain("incline barbell");
  });
  it("lists Same Pattern results in Same Muscles too", () => {
    const { samePattern, sameMuscles } = alternativesFor(bench, library, everything);
    for (const e of samePattern) expect(sameMuscles).toContain(e);
  });
  it("treats null and body-only equipment as the same Equipment", () => {
    const bound = ex("bound", { equipment: null, movementPattern: "cardio" });
    const kick = ex("kick", { equipment: "body only", movementPattern: "cardio" });
    expect(alternativesFor(bound, [bound, kick], everything).samePattern).toEqual([]);
  });
  it("excludes candidates whose enriched Equipment the profile lacks", () => {
    const pullups = ex("pullups", { equipment: "body only", equipmentCategories: ["bodyweight", "pull-up bar"] });
    const assisted = ex("assisted", { equipment: "other", equipmentCategories: ["band", "pull-up bar"] });
    const { sameMuscles } = alternativesFor(bench, [pullups, assisted], { equipment: ["body only", "other"] });
    expect(sameMuscles).toEqual([]);
    expect(alternativesFor(bench, [pullups], { equipment: ["body only", "pull-up bar"] }).sameMuscles).toEqual([pullups]);
  });
  it("never lists the Exercise itself or a muscle-unrelated one", () => {
    const { samePattern, sameMuscles } = alternativesFor(bench, library, everything);
    const ids = [...samePattern, ...sameMuscles].map((e) => e.id);
    expect(ids).not.toContain("barbell bench");
    expect(ids).not.toContain("squat");
  });
  it("lists each Exercise at most once per list", () => {
    const { samePattern, sameMuscles } = alternativesFor(bench, library, everything);
    expect(new Set(samePattern).size).toBe(samePattern.length);
    expect(new Set(sameMuscles).size).toBe(sameMuscles.length);
  });
  it("only includes Exercises the Gym Profile supports", () => {
    const { samePattern, sameMuscles } = alternativesFor(bench, library, { equipment: ["barbell", "dumbbell"] });
    expect(samePattern.map((e) => e.id)).toEqual(["dumbbell bench"]);
    expect(sameMuscles.map((e) => e.id)).toEqual(["dumbbell bench", "fly", "incline barbell"]);
  });
  it("returns empty lists when nothing matches", () => {
    expect(alternativesFor(squat, [squat], everything)).toEqual({ samePattern: [], sameMuscles: [] });
  });

  describe("bundled catalog", () => {
    const catalog = bundledExercises.map((e) => ({
      ...e,
      ...(enrichments as Record<string, Partial<AlternativeCandidate>>)[e.id],
    })) as unknown as (AlternativeCandidate & {
      equipmentCategories: string[];
    })[];
    const isBodyweightOnly = (e: { equipmentCategories: string[] }) => e.equipmentCategories.every((c) => c === "bodyweight");
    const sources = [
      ...new Map(
        catalog.map((e) => [`${e.movementPattern}|${e.primaryMuscles}|${e.equipment ?? "body only"}|${e.equipmentCategories}`, e]),
      ).values(),
    ];
    const profiles = GYM_PROFILE_PRESETS.map((p) => p.settings);

    it("only returns candidates whose enriched Equipment the profile provides", () => {
      const lacks = (equipment: string[], e: { equipmentCategories: string[] }) =>
        (e.equipmentCategories.includes("pull-up bar") && !equipment.includes("pull-up bar")) ||
        (e.equipmentCategories.includes("band") && !equipment.includes("bands"));
      for (const profile of profiles)
        for (const from of sources) {
          const { samePattern, sameMuscles } = alternativesFor(from, catalog, profile);
          for (const e of [...samePattern, ...sameMuscles]) expect(lacks(profile.equipment, e), `${e.id} in ${profile.name}`).toBe(false);
        }
    });
    it("filters only on Equipment selectable in a Gym Profile", () => {
      const selectable = gymProfileEquipmentOptions([...new Set(bundledExercises.flatMap((e) => (e.equipment ? [e.equipment] : [])))]);
      const required = new Set(catalog.flatMap((e) => e.equipmentCategories));
      const withBar = { equipment: [...selectable] };
      const withoutBar = { equipment: selectable.filter((o) => o !== "pull-up bar") };
      const chinUp = catalog.find((e) => e.id === "Chin-Up")!;
      for (const id of ["Pullups", "Band_Assisted_Pull-Up"]) {
        expect(required.has("pull-up bar")).toBe(true);
        expect(
          alternativesFor(chinUp, catalog, withBar).sameMuscles.map((e) => e.id),
          id,
        ).toContain(id);
        expect(
          alternativesFor(chinUp, catalog, withoutBar).sameMuscles.map((e) => e.id),
          id,
        ).not.toContain(id);
      }
    });
    it("lists every Same Pattern result under Same Muscles", () => {
      for (const profile of [...profiles, { equipment: [...new Set(catalog.flatMap((e) => (e.equipment ? [e.equipment] : [])))] }])
        for (const from of sources) {
          const { samePattern, sameMuscles } = alternativesFor(from, catalog, profile);
          const ids = new Set(sameMuscles.map((e) => e.id));
          expect(
            samePattern.filter((e) => !ids.has(e.id)).map((e) => e.id),
            from.id,
          ).toEqual([]);
        }
    });
    it("never offers bodyweight-only Same Pattern alternatives to bodyweight-only Exercises", () => {
      const all = { equipment: ["body only"] };
      for (const from of sources.filter(isBodyweightOnly))
        for (const e of alternativesFor(from, catalog, all).samePattern) expect(isBodyweightOnly(e), `${from.id} -> ${e.id}`).toBe(false);
    });
  });
});
