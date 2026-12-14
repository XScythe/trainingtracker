import { describe, expect, it } from "vitest";
import bundledExercises from "../../assets/free-exercise-db/exercises.json";
import enrichments from "../../assets/exercise-enrichment.json";
import type { ExerciseEnrichment } from "./exercise-enrichment";
import {
  applyMetadata,
  categoriesOfRequirement,
  equipmentCategoriesFor,
  metadataChanges,
  metadataProblems,
  meetsRequirement,
  requiredEquipmentOf,
  supportsExercise,
  withListedEquipment,
  type ExerciseMetadata,
} from "./exercise-metadata";
import { GYM_PROFILE_PRESETS, gymProfileEquipmentOptions } from "./gym-profile";

const metadata: ExerciseMetadata = {
  name: "Bench Press",
  movementPattern: "horizontal push",
  primaryMuscles: ["chest"],
  secondaryMuscles: ["triceps", "shoulders"],
  equipment: "barbell",
  requiredEquipment: ["barbell"],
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
    requiredEquipment: undefined,
    equipmentCategories: ["barbell", "other"] as const,
    barTags: ["barbell", "e-z curl bar"],
  };
  const { requiredEquipment: _, ...enriched } = exercise;

  it("replaces the given fields and keeps the Exercise's own Equipment requirement", () => {
    expect(applyMetadata(enriched, { name: "Floor Press", primaryMuscles: ["triceps"] })).toEqual({
      ...enriched,
      name: "Floor Press",
      primaryMuscles: ["triceps"],
      requiredEquipment: ["barbell", "e-z curl bar", "other"],
    });
  });

  it("keeps the requirement when only the listed Equipment changes", () => {
    expect(applyMetadata(enriched, { equipment: "dumbbell" })).toMatchObject({
      equipment: "dumbbell",
      requiredEquipment: ["barbell", "e-z curl bar", "other"],
      equipmentCategories: ["barbell", "other"],
    });
  });

  it("replaces the Equipment categories and bar tags with a changed requirement", () => {
    const { barTags: _bars, ...rest } = enriched;
    expect(applyMetadata(enriched, { requiredEquipment: ["dumbbell", "other"] })).toEqual({
      ...rest,
      requiredEquipment: ["dumbbell", "other"],
      equipmentCategories: ["dumbbell", "other"],
    });
    expect(applyMetadata(enriched, { requiredEquipment: [] })).toMatchObject({
      requiredEquipment: [],
      equipmentCategories: ["bodyweight"],
    });
  });
});

const catalog = bundledExercises.map((e) => ({ ...e, ...(enrichments as Record<string, ExerciseEnrichment>)[e.id] }));
const byId = (id: string) => catalog.find((e) => e.id === id)!;

describe("Equipment an Exercise needs", () => {
  // Hand-verified against the enrichment: every bundled entry whose single listed tag cannot describe what it needs.
  it.each([
    ["Band_Assisted_Pull-Up", ["bands", "pull-up bar"]],
    ...[
      "Box_Squat_with_Bands",
      "Deadlift_with_Bands",
      "Rack_Pull_with_Bands",
      "Reverse_Band_Bench_Press",
      "Reverse_Band_Box_Squat",
      "Reverse_Band_Deadlift",
      "Reverse_Band_Power_Squat",
      "Reverse_Band_Sumo_Deadlift",
      "Speed_Box_Squat",
      "Squat_with_Bands",
      "Sumo_Deadlift_with_Bands",
    ].map((id) => [id, ["bands", "barbell"]]),
    ["Close-Grip_EZ-Bar_Curl_with_Band", ["bands", "e-z curl bar"]],
    ["Barbell_Curls_Lying_Against_An_Incline", ["barbell", "other"]],
    ["Incline_Barbell_Triceps_Extension", ["barbell", "other"]],
    ["Decline_EZ_Bar_Triceps_Extension", ["e-z curl bar", "other"]],
    ["Preacher_Curl", ["e-z curl bar", "other"]],
    ["EZ-Bar_Skullcrusher", ["e-z curl bar", "other"]],
    ["Reverse_Barbell_Preacher_Curls", ["e-z curl bar", "other"]],
    ...[
      "Lying_Close-Grip_Barbell_Triceps_Extension_Behind_The_Head",
      "Lying_High_Bench_Barbell_Curl",
      "Seated_Close-Grip_Concentration_Barbell_Curl",
      "Lying_Close-Grip_Barbell_Triceps_Press_To_Chin",
      "Lying_Triceps_Press",
    ].map((id) => [id, ["barbell", "e-z curl bar", "other"]]),
    ["Spider_Curl", ["barbell", "other"]],
    ...[
      "Chin-Up",
      "Gorilla_Chin_Crunch",
      "Hanging_Leg_Raise",
      "Hanging_Pike",
      "Pullups",
      "V-Bar_Pullup",
      "Wide-Grip_Rear_Pull-Up",
      "Wind_Sprints",
      "Gironda_Sternum_Chins",
      "Mixed_Grip_Chin",
      "One_Arm_Chin-Up",
      "One_Handed_Hang",
      "Rocky_Pull-Ups_Pulldowns",
      "Side_To_Side_Chins",
      "Scapular_Pull-Up",
    ].map((id) => [id, ["pull-up bar"]]),
    ["Close-Grip_EZ_Bar_Curl", ["e-z curl bar"]],
    ["Standing_Overhead_Barbell_Triceps_Extension", ["barbell", "e-z curl bar"]],
    ["Seated_Band_Hamstring_Curl", ["bands", "other"]],
    ["Weighted_Sit-Ups_-_With_Bands", ["bands", "other"]],
    ["Weighted_Pull_Ups", ["other", "pull-up bar"]],
    ["Barbell_Curl", ["barbell"]],
    ["3_4_Sit-Up", []],
  ] as [string, string[]][])("%s needs %j", (id, required) => {
    expect(requiredEquipmentOf(byId(id))).toEqual(required);
  });

  const selectable = gymProfileEquipmentOptions([...new Set(catalog.flatMap((e) => (e.equipment ? [e.equipment] : [])))]);
  const profiles = [
    ...GYM_PROFILE_PRESETS.map((p) => p.settings.equipment),
    selectable,
    ...selectable.map((t) => selectable.filter((o) => o !== t)),
    ...selectable.map((t) => [t]),
  ];

  it("round-trips every bundled entry: saving its requirement unchanged keeps where it is offered", () => {
    const enrichedNeeds = (e: (typeof catalog)[number], profile: string[]) =>
      e.equipmentCategories.every((c) => {
        if (c === "bodyweight") return true;
        if (c === "barbell") return (e.barTags ?? [e.equipment]).some((t) => profile.includes(t!));
        const tags = {
          dumbbell: ["dumbbell"],
          kettlebell: ["kettlebells"],
          machine: ["machine"],
          cable: ["cable"],
          band: ["bands"],
          ball: ["medicine ball", "exercise ball"],
          other: ["other", "foam roll"],
          "pull-up bar": ["pull-up bar"],
        }[c];
        return profile.includes(tags.includes(e.equipment!) ? e.equipment! : tags[0]);
      });
    const changed = profiles.flatMap((profile) =>
      catalog.flatMap((e) => {
        const saved = applyMetadata(e, { requiredEquipment: requiredEquipmentOf(e) });
        const differs =
          meetsRequirement(profile, saved.requiredEquipment) !== enrichedNeeds(e, profile) ||
          meetsRequirement(profile, applyMetadata(e, {}).requiredEquipment) !== enrichedNeeds(e, profile);
        return differs ? [`${e.id} with ${profile.join("+")}`] : [];
      }),
    );
    expect(changed).toEqual([]);
  });

  it("is met by every required tag and any one required bar", () => {
    expect(meetsRequirement(["other"], ["barbell", "e-z curl bar", "other"])).toBe(false);
    expect(meetsRequirement(["e-z curl bar", "other"], ["barbell", "e-z curl bar", "other"])).toBe(true);
    expect(meetsRequirement(["bands"], ["bands", "pull-up bar"])).toBe(false);
    expect(meetsRequirement(["bands", "pull-up bar"], ["bands", "pull-up bar"])).toBe(true);
    expect(meetsRequirement([], [])).toBe(true);
  });
});

describe("a Gym Profile supporting an Exercise", () => {
  const home = { equipment: ["dumbbell", "body only"] };

  it("decides by the effective requirement, never by the listed Equipment tag", () => {
    expect(supportsExercise(home, { equipment: "dumbbell", requiredEquipment: ["dumbbell"] })).toBe(true);
    expect(supportsExercise(home, { equipment: "machine", requiredEquipment: [] })).toBe(true);
    expect(supportsExercise(home, { equipment: "dumbbell", requiredEquipment: ["dumbbell", "other"] })).toBe(false);
    expect(supportsExercise(home, { equipment: null, requiredEquipment: ["pull-up bar"] })).toBe(false);
    expect(supportsExercise({ equipment: ["bands"] }, { equipment: "bands", requiredEquipment: ["bands", "pull-up bar"] })).toBe(false);
  });

  it("derives the requirement of an Exercise that carries none from its Equipment categories and bars", () => {
    expect(supportsExercise(home, { equipment: null, equipmentCategories: ["bodyweight"] })).toBe(true);
    expect(supportsExercise(home, { equipment: null, equipmentCategories: ["bodyweight", "pull-up bar"] })).toBe(false);
    expect(supportsExercise(home, { equipment: "dumbbell", equipmentCategories: ["dumbbell", "other"] })).toBe(false);
    expect(
      supportsExercise(
        { equipment: ["e-z curl bar"] },
        { equipment: "barbell", equipmentCategories: ["barbell"], barTags: ["barbell", "e-z curl bar"] },
      ),
    ).toBe(true);
  });

  it("agrees with the requirement for every bundled Exercise and preset", () => {
    const differs = GYM_PROFILE_PRESETS.flatMap(({ settings }) =>
      catalog.filter((e) => supportsExercise(settings, e) !== meetsRequirement(settings.equipment, applyMetadata(e, {}).requiredEquipment)),
    );
    expect(differs).toEqual([]);
  });
});

describe("listing an Exercise under other Equipment", () => {
  const incline: ExerciseMetadata = { ...metadata, equipment: "barbell", requiredEquipment: ["barbell", "other"] };

  it("swaps the listed bar and keeps the bench", () => {
    expect(withListedEquipment(incline, "e-z curl bar")).toMatchObject({
      equipment: "e-z curl bar",
      requiredEquipment: ["e-z curl bar", "other"],
    });
  });

  it("keeps switchable bars when the new tag is already required", () => {
    const switchable = { ...incline, requiredEquipment: ["barbell", "e-z curl bar", "other"] };
    expect(withListedEquipment(switchable, "e-z curl bar").requiredEquipment).toEqual(["barbell", "e-z curl bar", "other"]);
  });

  it("adds a newly listed tag to requirements the old tag was not part of, and needs nothing for body only or none", () => {
    const pullups: ExerciseMetadata = { ...metadata, equipment: "body only", requiredEquipment: ["pull-up bar"] };
    expect(withListedEquipment(pullups, "other").requiredEquipment).toEqual(["other", "pull-up bar"]);
    expect(withListedEquipment(pullups, null)).toMatchObject({ equipment: null, requiredEquipment: ["pull-up bar"] });
    expect(withListedEquipment(incline, "body only").requiredEquipment).toEqual(["other"]);
    expect(withListedEquipment(incline, null).requiredEquipment).toEqual(["other"]);
  });

  it("changes nothing when the current tag is reselected, for every bundled Exercise", () => {
    const changed = catalog
      .map((e) => ({ ...metadata, equipment: e.equipment, requiredEquipment: applyMetadata(e, {}).requiredEquipment, id: e.id }))
      .filter((m) => JSON.stringify(withListedEquipment(m, m.equipment)) !== JSON.stringify(m))
      .map((m) => m.id);
    expect(changed).toEqual([]);
  });

  it.each<[string, string | null, string[]]>([
    ["a listed tag it was cleared of", "other", []],
    ["a listed tag absent from what it needs", "other", ["bands", "pull-up bar"]],
    ["a listed bar it does not need", "barbell", ["e-z curl bar"]],
    ["a listed tag outside the Gym Profile tags", "landmine", ["other"]],
    ["a listed tag it needs", "dumbbell", ["dumbbell"]],
    ["body only", "body only", ["pull-up bar"]],
    ["none", null, ["pull-up bar"]],
  ])("changes nothing when %s is reselected", (_, equipment, requiredEquipment) => {
    const m: ExerciseMetadata = { ...metadata, equipment, requiredEquipment };
    expect(withListedEquipment(m, equipment)).toEqual(m);
  });
});

describe("the Equipment categories of a requirement", () => {
  it("are in one order, whichever tags require them, so two Exercises needing the same compare equal", () => {
    expect(categoriesOfRequirement(["dumbbell", "e-z curl bar"])).toEqual(["barbell", "dumbbell"]);
  });

  it("leave bodyweight out beside any Equipment", () => {
    expect(categoriesOfRequirement(["body only", "dumbbell"])).toEqual(["dumbbell"]);
  });
});
