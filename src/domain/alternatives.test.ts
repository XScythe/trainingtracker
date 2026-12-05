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
    const BAR = [
      "Chin-Up",
      "Gironda_Sternum_Chins",
      "Gorilla_Chin_Crunch",
      "Hanging_Leg_Raise",
      "Hanging_Pike",
      "Mixed_Grip_Chin",
      "One_Arm_Chin-Up",
      "One_Handed_Hang",
      "Rocky_Pull-Ups_Pulldowns",
      "Scapular_Pull-Up",
      "Side_To_Side_Chins",
      "V-Bar_Pullup",
      "Weighted_Pull_Ups",
      "Wide-Grip_Rear_Pull-Up",
      "Wind_Sprints",
      "Pullups",
      "Band_Assisted_Pull-Up",
    ];
    const BANDS = [
      "Box_Squat_with_Bands",
      "Close-Grip_EZ-Bar_Curl_with_Band",
      "Deadlift_with_Bands",
      "Rack_Pull_with_Bands",
      "Reverse_Band_Bench_Press",
      "Reverse_Band_Box_Squat",
      "Reverse_Band_Deadlift",
      "Reverse_Band_Power_Squat",
      "Reverse_Band_Sumo_Deadlift",
      "Seated_Band_Hamstring_Curl",
      "Speed_Box_Squat",
      "Squat_with_Bands",
      "Sumo_Deadlift_with_Bands",
      "Weighted_Sit-Ups_-_With_Bands",
      "Band_Assisted_Pull-Up",
    ];
    const NO_GENERIC_OTHER = [
      "Band_Assisted_Pull-Up",
      "Gironda_Sternum_Chins",
      "Mixed_Grip_Chin",
      "One_Arm_Chin-Up",
      "One_Handed_Hang",
      "Rocky_Pull-Ups_Pulldowns",
      "Side_To_Side_Chins",
    ];
    const byId = (id: string) => catalog.find((e) => e.id === id)!;

    const EZ_ONLY = ["Close-Grip_EZ_Bar_Curl", "Decline_EZ_Bar_Triceps_Extension", "Preacher_Curl"];
    const EITHER_BAR = [
      "Lying_Close-Grip_Barbell_Triceps_Extension_Behind_The_Head",
      "Lying_High_Bench_Barbell_Curl",
      "Seated_Close-Grip_Concentration_Barbell_Curl",
      "Standing_Overhead_Barbell_Triceps_Extension",
      "Lying_Close-Grip_Barbell_Triceps_Press_To_Chin",
      "Lying_Triceps_Press",
    ];
    const STRAIGHT_ONLY = ["Spider_Curl"];
    it("honours the hand-verified bar and bench requirements of the bundled instructions", () => {
      const BAR_TABLE: [string, string[], string[]][] = [
        ["Close-Grip_EZ_Bar_Curl", ["e-z curl bar"], []],
        ["Decline_EZ_Bar_Triceps_Extension", ["e-z curl bar"], ["other"]],
        ["Preacher_Curl", ["e-z curl bar"], ["other"]],
        ["Lying_Close-Grip_Barbell_Triceps_Extension_Behind_The_Head", ["barbell", "e-z curl bar"], ["other"]],
        ["Lying_High_Bench_Barbell_Curl", ["barbell", "e-z curl bar"], ["other"]],
        ["Seated_Close-Grip_Concentration_Barbell_Curl", ["barbell", "e-z curl bar"], ["other"]],
        ["Standing_Overhead_Barbell_Triceps_Extension", ["barbell", "e-z curl bar"], []],
        ["Lying_Close-Grip_Barbell_Triceps_Press_To_Chin", ["barbell", "e-z curl bar"], ["other"]],
        ["Lying_Triceps_Press", ["barbell", "e-z curl bar"], ["other"]],
        ["Spider_Curl", ["barbell"], ["other"]],
      ];
      for (const [id, bars, extra] of BAR_TABLE) {
        const target = byId(id);
        const from = { ...target, id: `from ${id}` };
        const offered = (equipment: string[]) => alternativesFor(from, catalog, { equipment }).sameMuscles.some((e) => e.id === id);
        for (const bar of ["barbell", "e-z curl bar"]) {
          const accepted = bars.includes(bar);
          expect(offered(["body only", bar, ...extra]), `${id} with ${bar}+${extra}`).toBe(accepted);
          if (extra.length) expect(offered(["body only", bar]), `${id} with ${bar} only`).toBe(false);
        }
      }
    });
    it("keeps same-setup bar and bench Exercises out of Same Pattern in both directions", () => {
      const commercial = GYM_PROFILE_PRESETS.find((p) => p.settings.name === "Commercial gym")!.settings;
      const SAME_SETUP: [string, string][] = [
        ["Preacher_Curl", "Reverse_Barbell_Preacher_Curls"],
        ["Lying_Close-Grip_Barbell_Triceps_Extension_Behind_The_Head", "EZ-Bar_Skullcrusher"],
        ["Lying_Close-Grip_Barbell_Triceps_Press_To_Chin", "EZ-Bar_Skullcrusher"],
        ["Lying_Triceps_Press", "EZ-Bar_Skullcrusher"],
        ["Lying_Triceps_Press", "Incline_Barbell_Triceps_Extension"],
        ["Lying_High_Bench_Barbell_Curl", "Barbell_Curls_Lying_Against_An_Incline"],
      ];
      const ids = (from: string, kind: "samePattern" | "sameMuscles") =>
        alternativesFor(byId(from), catalog, commercial)[kind].map((e) => e.id);
      for (const [a, b] of SAME_SETUP)
        for (const [x, y] of [
          [a, b],
          [b, a],
        ] as const) {
          expect(ids(x, "sameMuscles"), `${y} in Same Muscles of ${x}`).toContain(y);
          expect(ids(x, "samePattern"), `${y} in Same Pattern of ${x}`).not.toContain(y);
        }
      expect(ids("Preacher_Curl", "samePattern")).toContain("Preacher_Hammer_Dumbbell_Curl");
      expect(ids("Preacher_Curl", "samePattern")).toContain("Reverse_Barbell_Curl");
    });
    it("keeps bar and bench Exercises needing different bars in Same Pattern in both directions", () => {
      const commercial = GYM_PROFILE_PRESETS.find((p) => p.settings.name === "Commercial gym")!.settings;
      const DIFFERENT_BAR: [string, string][] = [
        ["Barbell_Curls_Lying_Against_An_Incline", "Preacher_Curl"],
        ["Barbell_Curls_Lying_Against_An_Incline", "Reverse_Barbell_Preacher_Curls"],
        ["Decline_EZ_Bar_Triceps_Extension", "Incline_Barbell_Triceps_Extension"],
        ["EZ-Bar_Skullcrusher", "Incline_Barbell_Triceps_Extension"],
        ["Preacher_Curl", "Spider_Curl"],
        ["Reverse_Barbell_Preacher_Curls", "Spider_Curl"],
      ];
      const bars = (e: AlternativeCandidate) => e.barTags ?? [e.equipment ?? "body only"];
      const barOnBench = catalog.filter((e) => [...e.equipmentCategories].sort().join("+") === "barbell+other");
      const disjoint = barOnBench.flatMap((a) =>
        barOnBench
          .filter(
            (b) =>
              a.id < b.id &&
              a.movementPattern === b.movementPattern &&
              a.primaryMuscles.some((m) => b.primaryMuscles.includes(m)) &&
              !bars(a).some((t) => bars(b).includes(t)),
          )
          .map((b) => [a.id, b.id]),
      );
      expect(disjoint).toEqual(DIFFERENT_BAR);
      expect(alternativesFor(byId("Spider_Curl"), catalog, { equipment: ["barbell", "other"] }).samePattern.map((e) => e.id)).not.toContain(
        "Preacher_Curl",
      );
      for (const [a, b] of DIFFERENT_BAR)
        for (const [x, y] of [
          [a, b],
          [b, a],
        ] as const)
          expect(
            alternativesFor(byId(x), catalog, commercial).samePattern.map((e) => e.id),
            `${y} in Same Pattern of ${x}`,
          ).toContain(y);
    });
    it("tells bar and bench Exercises apart by whether they can share a bar", () => {
      const benchBar = (id: string, equipment: string, barTags?: string[]) =>
        ex(id, { equipment, movementPattern: "isolation", equipmentCategories: ["barbell", "other"], ...(barTags ? { barTags } : {}) });
      const straight = benchBar("straight", "barbell");
      const ez = benchBar("ez", "e-z curl bar");
      const either = benchBar("either", "barbell", ["barbell", "e-z curl bar"]);
      const ezByTag = benchBar("ez by tag", "barbell", ["e-z curl bar"]);
      const straightByTag = benchBar("straight by tag", "e-z curl bar", ["barbell"]);
      const all = [straight, ez, either, ezByTag, straightByTag];
      const profile = { equipment: ["barbell", "e-z curl bar", "other"] };
      const pattern = (from: AlternativeCandidate) =>
        alternativesFor(from, all, profile)
          .samePattern.map((e) => e.id)
          .sort();
      expect(pattern(straight)).toEqual(["ez", "ez by tag"]);
      expect(pattern(ez)).toEqual(["straight", "straight by tag"]);
      expect(pattern(either)).toEqual([]);
      expect(pattern(ezByTag)).toEqual(["straight", "straight by tag"]);
      expect(pattern(straightByTag)).toEqual(["ez", "ez by tag"]);
      const dbBench = (id: string, equipment: string) =>
        ex(id, { equipment, movementPattern: "isolation", equipmentCategories: ["dumbbell", "other"] });
      expect(alternativesFor(dbBench("a", "dumbbell"), [dbBench("b", "other")], { equipment: ["dumbbell", "other"] }).samePattern).toEqual(
        [],
      );
    });
    it("keeps bar-only Exercises with different bars out of Same Pattern, as the same Equipment category", () => {
      const commercial = GYM_PROFILE_PRESETS.find((p) => p.settings.name === "Commercial gym")!.settings;
      const pattern = (id: string) => alternativesFor(byId(id), catalog, commercial).samePattern.map((e) => e.id);
      expect(pattern("Barbell_Curl")).not.toContain("EZ-Bar_Curl");
      expect(pattern("EZ-Bar_Curl")).not.toContain("Barbell_Curl");
      expect(pattern("Barbell_Curl")).toContain("Preacher_Curl");
    });
    it("takes the bar tags from the Exercise metadata, not the domain module", () => {
      const from = ex("from", {});
      const custom = ex("custom", { equipment: "barbell", equipmentCategories: ["barbell"], barTags: ["e-z curl bar"] });
      expect(alternativesFor(from, [custom], { equipment: ["e-z curl bar"] }).sameMuscles).toEqual([custom]);
      expect(alternativesFor(from, [custom], { equipment: ["barbell"] }).sameMuscles).toEqual([]);
    });

    it("lists the hand-verified bar and band requirements in the catalog", () => {
      for (const id of BAR) expect(byId(id).equipmentCategories, id).toContain("pull-up bar");
      for (const id of BANDS) expect(byId(id).equipmentCategories, id).toContain("band");
    });
    it("requires a bar or bands only for the hand-verified Exercises, found by instructions and names", () => {
      const barText = /(pull|chin)-?up (bar|station)|chinning bar/;
      const bandName = /with bands?|using bands?|reverse band|band assisted|band hamstring/;
      for (const e of bundledExercises) {
        const cats = byId(e.id).equipmentCategories;
        if (barText.test(e.instructions.join(" ").toLowerCase())) expect(BAR, e.id).toContain(e.id);
        if (bandName.test(e.name.toLowerCase()) && e.equipment !== "bands") expect(BANDS, e.id).toContain(e.id);
        if (cats.includes("pull-up bar")) expect(BAR, e.id).toContain(e.id);
        if (cats.includes("band") && e.equipment !== "bands") expect(BANDS, e.id).toContain(e.id);
      }
    });
    it("recommends bar and band Exercises only with that Equipment, whatever the generic labels", () => {
      const sitUp = byId("3_4_Sit-Up");
      const bodyOnly = alternativesFor(sitUp, catalog, { equipment: ["body only"] }).sameMuscles.map((e) => e.id);
      for (const id of [...BAR, ...BANDS]) expect(bodyOnly, id).not.toContain(id);
      const chinUp = byId("Chin-Up");
      const noOther = alternativesFor(chinUp, catalog, { equipment: ["body only", "bands", "pull-up bar"] }).sameMuscles.map((e) => e.id);
      expect(noOther).toContain("Band_Assisted_Pull-Up");
      const noBands = alternativesFor(chinUp, catalog, { equipment: ["body only", "other", "barbell", "pull-up bar"] }).sameMuscles.map(
        (e) => e.id,
      );
      for (const id of BANDS) expect(noBands, id).not.toContain(id);
      const noBar = alternativesFor(chinUp, catalog, { equipment: ["body only", "other", "bands"] }).sameMuscles.map((e) => e.id);
      for (const id of BAR) expect(noBar, id).not.toContain(id);
    });
    it("matches Same Pattern on actual required Equipment, not catalog labels", () => {
      const all = { equipment: [...gymProfileEquipmentOptions(["body only", "other", "bands"])] };
      const pattern = (from: string) => alternativesFor(byId(from), catalog, all).samePattern.map((e) => e.id);
      const sameBar = ["Chin-Up", "Pullups", "Wide-Grip_Rear_Pull-Up"];
      const others = ["Gironda_Sternum_Chins", "Rocky_Pull-Ups_Pulldowns", "Side_To_Side_Chins"];
      for (const a of sameBar)
        for (const b of others) {
          expect(pattern(a), `${a} -> ${b}`).not.toContain(b);
          expect(pattern(b), `${b} -> ${a}`).not.toContain(a);
        }
      for (const b of others) {
        expect(pattern("Band_Assisted_Pull-Up"), b).toContain(b);
        expect(pattern(b), b).toContain("Band_Assisted_Pull-Up");
      }
    });
    it("keeps independently selectable Equipment distinct, in both directions of each pair", () => {
      const pairs = [
        ["barbell", "e-z curl bar"],
        ["medicine ball", "exercise ball"],
        ["other", "foam roll"],
      ];
      const rawTag = (e: { equipment: string | null }) => e.equipment ?? "body only";
      for (const [a, b] of pairs)
        for (const [selected, unselected] of [
          [a, b],
          [b, a],
        ]) {
          const profile = { equipment: ["body only", "bands", selected] };
          for (const from of sources) {
            const { samePattern, sameMuscles } = alternativesFor(from, catalog, profile);
            for (const e of [...samePattern, ...sameMuscles])
              expect(
                rawTag(e) === unselected &&
                  !NO_GENERIC_OTHER.includes(e.id) &&
                  ![...EZ_ONLY, ...EITHER_BAR, ...STRAIGHT_ONLY].includes(e.id),
                `${e.id} with ${selected} only`,
              ).toBe(false);
          }
        }
      const sitUp = byId("3_4_Sit-Up");
      const foam = alternativesFor(sitUp, catalog, { equipment: ["body only", "foam roll"] }).sameMuscles.map((e) => e.id);
      expect(foam).not.toContain("Ab_Roller");
      expect(alternativesFor(sitUp, catalog, { equipment: ["body only", "other"] }).sameMuscles.map((e) => e.id)).toContain("Ab_Roller");
    }, 60_000);
    it("matches the hand-verified separate requirements of Exercises whose generic other label was replaced", () => {
      const table: [string, string[]][] = [
        ["Weighted_Pull_Ups", ["pull-up bar", "other"]],
        ["Seated_Band_Hamstring_Curl", ["bands", "other"]],
        ["Weighted_Sit-Ups_-_With_Bands", ["bands", "other"]],
        ["Band_Assisted_Pull-Up", ["bands", "pull-up bar"]],
        ["Gironda_Sternum_Chins", ["pull-up bar"]],
        ["Mixed_Grip_Chin", ["pull-up bar"]],
        ["One_Arm_Chin-Up", ["pull-up bar"]],
        ["One_Handed_Hang", ["pull-up bar"]],
        ["Rocky_Pull-Ups_Pulldowns", ["pull-up bar"]],
        ["Side_To_Side_Chins", ["pull-up bar"]],
      ];
      for (const [id, needs] of table) {
        const target = byId(id);
        const from = { ...target, id: `from ${id}` };
        const offered = (equipment: string[]) => alternativesFor(from, catalog, { equipment }).sameMuscles.some((e) => e.id === id);
        expect(offered(["body only", ...needs]), `${id} with ${needs}`).toBe(true);
        for (const missing of needs)
          expect(offered(["body only", ...needs.filter((n) => n !== missing)]), `${id} without ${missing}`).toBe(false);
      }
    }, 60_000);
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
