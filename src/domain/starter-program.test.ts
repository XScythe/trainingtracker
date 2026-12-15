import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import enrichments from "../../assets/exercise-enrichment.json";
import library from "../../assets/free-exercise-db/exercises.json";
import type { ExerciseEnrichment } from "./exercise-enrichment";
import { requiredEquipmentOf } from "./exercise-metadata";
import { activeTargets, TRAINING_EXPERIENCES, type TrainingExperience } from "./goal-profile-targets";
import { GYM_PROFILE_PRESETS, presetSettings, type GymProfilePresetId } from "./gym-profile";
import { GOAL_PROFILES, type GoalProfile } from "./program";
import {
  starterProgram,
  TRAINING_DAYS,
  type StarterExercise,
  type StarterProgram,
  type TrainingDays,
  type StarterProgramInput,
} from "./starter-program";
import { MAJOR_MUSCLES } from "./starter-program-data";

const EXERCISES: StarterExercise[] = library.map((e) => {
  const enriched = { ...e, ...(enrichments as unknown as Record<string, ExerciseEnrichment>)[e.id] };
  return { ...enriched, requiredEquipment: requiredEquipmentOf(enriched), excluded: false };
});
const BY_ID = new Map(EXERCISES.map((e) => [e.id, e]));

/**
 * The major muscle groups a Starter Program covers, written out again here rather than imported: WHO 2020's "all major
 * muscle groups" (legs, hips, back, abdomen, chest, shoulders, arms) in the library's muscle names.
 */
const MAJOR: Record<string, string[]> = {
  quadriceps: ["quadriceps"],
  chest: ["chest"],
  back: ["lats", "middle back"],
  hamstrings: ["hamstrings"],
  shoulders: ["shoulders"],
  glutes: ["glutes"],
  biceps: ["biceps"],
  triceps: ["triceps"],
  calves: ["calves"],
  abdominals: ["abdominals"],
};

const build = (preset: GymProfilePresetId, goal: GoalProfile, experience: TrainingExperience, days: TrainingDays) =>
  starterProgram({
    goalProfile: goal,
    trainingExperience: experience,
    trainingDays: days,
    gymProfile: presetSettings(preset),
    exercises: EXERCISES,
  });

/** Weekly Hard Sets per major muscle group, prime movers only, as the Goal Profile's range counts them. */
function weeklyHardSets(program: StarterProgram): Record<string, number> {
  const slots = program.workoutTemplates.flatMap((t) => t.slots);
  return Object.fromEntries(
    Object.entries(MAJOR).map(([group, muscles]) => [
      group,
      slots
        .filter((s) => BY_ID.get(s.exerciseId)!.primaryMuscles.some((m) => muscles.includes(m)))
        .reduce((sum, s) => sum + s.prescription.sets, 0),
    ]),
  );
}

/**
 * Every Exercise a Starter Program may prescribe, checked by hand against the library's instructions: the muscle group and
 * what the instructions ask for that no Gym Profile Equipment tag names. An empty string needs the tags alone (with at
 * most the floor, a wall or a mat). Written out here, not derived from the generator or from `supportsExercise`, which
 * only knows the tags.
 */
const HAND_VERIFIED: Record<string, [group: string, fixture: string]> = {
  Barbell_Squat: ["quadriceps", "rack"],
  Leg_Press: ["quadriceps", ""],
  Dumbbell_Squat: ["quadriceps", ""],
  Goblet_Squat: ["quadriceps", ""],
  Hack_Squat: ["quadriceps", ""],
  Leg_Extensions: ["quadriceps", ""],
  "Squats_-_With_Bands": ["quadriceps", ""],
  Bodyweight_Squat: ["quadriceps", ""],
  Bodyweight_Walking_Lunge: ["quadriceps", ""],
  "Barbell_Bench_Press_-_Medium_Grip": ["chest", "bench and rack"],
  Incline_Dumbbell_Press: ["chest", "incline bench"],
  Dumbbell_Bench_Press: ["chest", "bench"],
  Machine_Bench_Press: ["chest", ""],
  Cable_Chest_Press: ["chest", ""],
  "Bench_Press_-_With_Bands": ["chest", "bench"],
  Alternating_Floor_Press: ["chest", ""],
  Pushups: ["chest", ""],
  "Incline_Push-Up": ["chest", "sturdy raised platform"],
  "Push-Up_Wide": ["chest", ""],
  "Wide-Grip_Lat_Pulldown": ["back", ""],
  Bent_Over_Barbell_Row: ["back", ""],
  Pullups: ["back", ""],
  Seated_Cable_Rows: ["back", ""],
  "Bent_Over_Two-Dumbbell_Row": ["back", ""],
  "Chin-Up": ["back", ""],
  Leverage_High_Row: ["back", ""],
  "Two-Arm_Kettlebell_Row": ["back", ""],
  Inverted_Row: ["back", "bar in a rack"],
  Romanian_Deadlift: ["hamstrings", ""],
  Lying_Leg_Curls: ["hamstrings", ""],
  "Stiff-Legged_Dumbbell_Deadlift": ["hamstrings", ""],
  Seated_Leg_Curl: ["hamstrings", ""],
  "Kettlebell_One-Legged_Deadlift": ["hamstrings", ""],
  Band_Good_Morning: ["hamstrings", ""],
  Ball_Leg_Curl: ["hamstrings", ""],
  Natural_Glute_Ham_Raise: ["hamstrings", "machine or preacher bench"],
  "Floor_Glute-Ham_Raise": ["hamstrings", "partner or anchor"],
  Standing_Military_Press: ["shoulders", "squat rack"],
  Side_Lateral_Raise: ["shoulders", ""],
  Dumbbell_Shoulder_Press: ["shoulders", "bench"],
  Standing_Dumbbell_Press: ["shoulders", ""],
  Machine_Shoulder_Military_Press: ["shoulders", ""],
  Cable_Shoulder_Press: ["shoulders", ""],
  Kettlebell_Seated_Press: ["shoulders", ""],
  "Shoulder_Press_-_With_Bands": ["shoulders", ""],
  Upright_Barbell_Row: ["shoulders", ""],
  "Handstand_Push-Ups": ["shoulders", ""],
  Barbell_Hip_Thrust: ["glutes", "bench"],
  Pull_Through: ["glutes", ""],
  Barbell_Glute_Bridge: ["glutes", ""],
  Hip_Extension_with_Bands: ["glutes", "post"],
  Butt_Lift_Bridge: ["glutes", ""],
  Single_Leg_Glute_Bridge: ["glutes", ""],
  Barbell_Curl: ["biceps", ""],
  Hammer_Curls: ["biceps", ""],
  Dumbbell_Bicep_Curl: ["biceps", ""],
  "EZ-Bar_Curl": ["biceps", ""],
  Standing_Biceps_Cable_Curl: ["biceps", ""],
  Machine_Bicep_Curl: ["biceps", ""],
  Triceps_Pushdown: ["triceps", ""],
  Standing_Dumbbell_Triceps_Extension: ["triceps", ""],
  "Close-Grip_Barbell_Bench_Press": ["triceps", "bench and rack"],
  Machine_Triceps_Extension: ["triceps", ""],
  Kettlebell_Overhead_Triceps_Extension: ["triceps", ""],
  Band_Skull_Crusher: ["triceps", "rack or bench"],
  Speed_Band_Overhead_Triceps: ["triceps", ""],
  Bench_Dips: ["triceps", "bench"],
  "Push-Ups_-_Close_Triceps_Position": ["triceps", ""],
  "Dips_-_Triceps_Version": ["triceps", "parallel bars"],
  Standing_Calf_Raises: ["calves", ""],
  Seated_Calf_Raise: ["calves", ""],
  Standing_Barbell_Calf_Raise: ["calves", "squat rack"],
  Standing_Dumbbell_Calf_Raise: ["calves", "raised board"],
  Calf_Raise_On_A_Dumbbell: ["calves", ""],
  "Calf_Raises_-_With_Bands": ["calves", ""],
  Cable_Crunch: ["abdominals", ""],
  Plank: ["abdominals", ""],
  Crunches: ["abdominals", ""],
  Reverse_Crunch: ["abdominals", ""],
  Dead_Bug: ["abdominals", ""],
  "Cross-Body_Crunch": ["abdominals", ""],
};

/** A Gym Profile with all of these is taken to be a full gym, with benches, racks and the rest of the fixtures above. */
const fullGym = (equipment: string[]) => ["barbell", "cable", "machine"].every((tag) => equipment.includes(tag));

/** Whether someone with this Equipment and Training Experience can do the Exercise, by the hand-verified table. */
function performable(id: string, equipment: string[], experience: TrainingExperience): boolean {
  const e = BY_ID.get(id)!;
  return (
    e.requiredEquipment!.every((tag) => equipment.includes(tag)) &&
    (HAND_VERIFIED[id][1] === "" || fullGym(equipment)) &&
    (e.level !== "expert" || experience === "advanced")
  );
}

/**
 * A hand-checked sample: each row was worked out from the rules below and their sources, the reps, rest and weekly Hard
 * Set floor from `docs/research/goal-profile-targets.md` and each Exercise's primary muscle and Equipment from the
 * bundled library. A failing row means the rules are wrong or the row is; never regenerate it from the output.
 *
 * - frequency: one Workout Template per training day; 2 and 3 days are full body, 4 is upper/lower twice, 5 is
 *   upper, lower, push, pull and legs.
 * - floor: a muscle's weekly Hard Sets are the low end of the Goal Profile's range for the Training Experience.
 * - share: they are spread over two of the Workout Templates that train it, three from 9 sets when three do; the
 *   remainder goes to the earliest.
 * - first / second: a muscle's Exercises alternate between the first two the Gym Profile supports, in preference order.
 * - only: the Gym Profile supports one Exercise for the muscle.
 * - reps and rest: the Goal Profile's rep range, and the middle of its rest range; a time-held Exercise holds 30–60 s.
 */
const CASES = {
  "commercial Hypertrophy intermediate 4": ["commercial", "Hypertrophy", "intermediate", 4],
  "commercial Hypertrophy intermediate 3": ["commercial", "Hypertrophy", "intermediate", 3],
  "commercial Strength beginner 3": ["commercial", "Strength", "beginner", 3],
  "commercial Strength advanced 2": ["commercial", "Strength", "advanced", 2],
  "commercial Fat Loss beginner 4": ["commercial", "Fat Loss", "beginner", 4],
  "bodyweight Muscular Endurance beginner 2": ["bodyweight", "Muscular Endurance", "beginner", 2],
  "home General Fitness advanced 5": ["home-dumbbells", "General Fitness", "advanced", 5],
} as const;

type Case = keyof typeof CASES;

const HAND_CHECKED: [Case, template: string, exerciseId: string, sets: number, range: string, restSeconds: number, rule: string][] = [
  // Hypertrophy intermediate: 6–15 reps, rest 2–3 min, 10 sets = 5 + 5.
  ["commercial Hypertrophy intermediate 4", "Upper A", "Barbell_Bench_Press_-_Medium_Grip", 5, "6–15 reps", 150, "first, floor"],
  ["commercial Hypertrophy intermediate 4", "Upper A", "Wide-Grip_Lat_Pulldown", 5, "6–15 reps", 150, "first: back by lats"],
  ["commercial Hypertrophy intermediate 4", "Upper A", "Standing_Military_Press", 5, "6–15 reps", 150, "first"],
  ["commercial Hypertrophy intermediate 4", "Upper A", "Barbell_Curl", 5, "6–15 reps", 150, "first"],
  ["commercial Hypertrophy intermediate 4", "Upper A", "Triceps_Pushdown", 5, "6–15 reps", 150, "first"],
  ["commercial Hypertrophy intermediate 4", "Upper B", "Incline_Dumbbell_Press", 5, "6–15 reps", 150, "second"],
  ["commercial Hypertrophy intermediate 4", "Upper B", "Bent_Over_Barbell_Row", 5, "6–15 reps", 150, "second: back by middle back"],
  ["commercial Hypertrophy intermediate 4", "Upper B", "Side_Lateral_Raise", 5, "6–15 reps", 150, "second"],
  ["commercial Hypertrophy intermediate 4", "Upper B", "Hammer_Curls", 5, "6–15 reps", 150, "second"],
  ["commercial Hypertrophy intermediate 4", "Upper B", "Standing_Dumbbell_Triceps_Extension", 5, "6–15 reps", 150, "second"],
  ["commercial Hypertrophy intermediate 4", "Lower A", "Barbell_Squat", 5, "6–15 reps", 150, "frequency, first"],
  ["commercial Hypertrophy intermediate 4", "Lower A", "Romanian_Deadlift", 5, "6–15 reps", 150, "first"],
  ["commercial Hypertrophy intermediate 4", "Lower A", "Barbell_Hip_Thrust", 5, "6–15 reps", 150, "first"],
  ["commercial Hypertrophy intermediate 4", "Lower A", "Standing_Calf_Raises", 5, "6–15 reps", 150, "first"],
  ["commercial Hypertrophy intermediate 4", "Lower A", "Cable_Crunch", 5, "6–15 reps", 150, "first"],
  ["commercial Hypertrophy intermediate 4", "Lower B", "Leg_Press", 5, "6–15 reps", 150, "second"],
  ["commercial Hypertrophy intermediate 4", "Lower B", "Lying_Leg_Curls", 5, "6–15 reps", 150, "second"],
  ["commercial Hypertrophy intermediate 4", "Lower B", "Plank", 5, "30–60 seconds", 150, "second, time held"],
  // 10 sets over three full-body days: 4 + 3 + 3, and the third day is the first Exercise again.
  ["commercial Hypertrophy intermediate 3", "Full Body A", "Barbell_Squat", 4, "6–15 reps", 150, "share: remainder first"],
  ["commercial Hypertrophy intermediate 3", "Full Body B", "Leg_Press", 3, "6–15 reps", 150, "share, second"],
  ["commercial Hypertrophy intermediate 3", "Full Body C", "Barbell_Squat", 3, "6–15 reps", 150, "share, first again"],
  // Strength beginner: 6–10 reps, rest 2–3 min, 6 sets = 3 + 3 over two of the three days.
  ["commercial Strength beginner 3", "Full Body A", "Barbell_Squat", 3, "6–10 reps", 150, "share: two of three"],
  ["commercial Strength beginner 3", "Full Body B", "Barbell_Bench_Press_-_Medium_Grip", 3, "6–10 reps", 150, "share, first"],
  ["commercial Strength beginner 3", "Full Body C", "Incline_Dumbbell_Press", 3, "6–10 reps", 150, "share, second"],
  // Strength advanced: 1–6 reps, rest 3–5 min, 10 sets = 5 + 5 over the two days.
  ["commercial Strength advanced 2", "Full Body A", "Barbell_Squat", 5, "1–6 reps", 240, "reps and rest"],
  ["commercial Strength advanced 2", "Full Body B", "Leg_Press", 5, "1–6 reps", 240, "reps and rest, second"],
  // Fat Loss beginner: 6–15 reps, rest 1.5–3 min (2:15), 6 sets = 3 + 3.
  ["commercial Fat Loss beginner 4", "Upper A", "Barbell_Bench_Press_-_Medium_Grip", 3, "6–15 reps", 135, "floor, reps and rest"],
  ["commercial Fat Loss beginner 4", "Lower B", "Leg_Press", 3, "6–15 reps", 135, "floor, second"],
  // Muscular Endurance beginner: 12–20 reps, rest 0.5–2 min (1:15), 4 sets = 2 + 2.
  ["bodyweight Muscular Endurance beginner 2", "Full Body A", "Bodyweight_Squat", 2, "12–20 reps", 75, "bodyweight, first"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body A", "Pushups", 2, "12–20 reps", 75, "bodyweight, first"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body A", "Butt_Lift_Bridge", 2, "12–20 reps", 75, "first: no bench"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body A", "Push-Ups_-_Close_Triceps_Position", 2, "12–20 reps", 75, "only: no bench"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body A", "Plank", 2, "30–60 seconds", 75, "time held"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body B", "Bodyweight_Walking_Lunge", 2, "12–20 reps", 75, "bodyweight, second"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body B", "Push-Up_Wide", 2, "12–20 reps", 75, "second: no platform"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body B", "Single_Leg_Glute_Bridge", 2, "12–20 reps", 75, "second"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body B", "Push-Ups_-_Close_Triceps_Position", 2, "12–20 reps", 75, "only, again"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body B", "Crunches", 2, "12–20 reps", 75, "second"],
  // General Fitness advanced: 6–15 reps, rest 1.5–3 min (2:15), 8 sets = 4 + 4.
  ["home General Fitness advanced 5", "Upper", "Pushups", 4, "6–15 reps", 135, "frequency, first: no bench"],
  ["home General Fitness advanced 5", "Upper", "Bent_Over_Two-Dumbbell_Row", 4, "6–15 reps", 135, "only"],
  ["home General Fitness advanced 5", "Lower", "Dumbbell_Squat", 4, "6–15 reps", 135, "first"],
  ["home General Fitness advanced 5", "Lower", "Calf_Raise_On_A_Dumbbell", 4, "6–15 reps", 135, "only: no board"],
  ["home General Fitness advanced 5", "Push", "Push-Up_Wide", 4, "6–15 reps", 135, "frequency, second"],
  ["home General Fitness advanced 5", "Push", "Standing_Dumbbell_Press", 4, "6–15 reps", 135, "second: standing"],
  ["home General Fitness advanced 5", "Push", "Push-Ups_-_Close_Triceps_Position", 4, "6–15 reps", 135, "second"],
  ["home General Fitness advanced 5", "Pull", "Bent_Over_Two-Dumbbell_Row", 4, "6–15 reps", 135, "only, again"],
  ["home General Fitness advanced 5", "Pull", "Dumbbell_Bicep_Curl", 4, "6–15 reps", 135, "second"],
  ["home General Fitness advanced 5", "Legs", "Single_Leg_Glute_Bridge", 4, "6–15 reps", 135, "second"],
  ["home General Fitness advanced 5", "Legs", "Crunches", 4, "6–15 reps", 135, "second"],
];

/** A Workout Template's Exercises in order: `rule` order, muscle by muscle. */
const exerciseIds = (program: StarterProgram) =>
  Object.fromEntries(program.workoutTemplates.map((t) => [t.name, t.slots.map((s) => s.exerciseId)]));

describe("Starter Program", () => {
  it.each(HAND_CHECKED)("%s, %s: %s %i × %s", (name, templateName, exerciseId, sets, range, restSeconds) => {
    const [preset, goal, experience, days] = CASES[name];
    const template = build(preset, goal, experience, days).workoutTemplates.find((t) => t.name === templateName);
    const slot = template?.slots.find((s) => s.exerciseId === exerciseId);
    const p = slot?.prescription;
    expect(p && { sets: p.sets, range: `${p.min}–${p.max} ${p.measure}`, restSeconds: p.restSeconds }).toEqual({
      sets,
      range,
      restSeconds,
    });
  });

  it("orders a full-body Workout Template muscle by muscle, the big ones first", () => {
    expect(exerciseIds(build("commercial", "Strength", "beginner", 3))).toEqual({
      "Full Body A": [
        "Barbell_Squat",
        "Wide-Grip_Lat_Pulldown",
        "Romanian_Deadlift",
        "Barbell_Hip_Thrust",
        "Barbell_Curl",
        "Standing_Calf_Raises",
        "Cable_Crunch",
      ],
      "Full Body B": [
        "Leg_Press",
        "Barbell_Bench_Press_-_Medium_Grip",
        "Lying_Leg_Curls",
        "Standing_Military_Press",
        "Hammer_Curls",
        "Triceps_Pushdown",
        "Plank",
      ],
      "Full Body C": [
        "Incline_Dumbbell_Press",
        "Bent_Over_Barbell_Row",
        "Side_Lateral_Raise",
        "Pull_Through",
        "Standing_Dumbbell_Triceps_Extension",
        "Seated_Calf_Raise",
      ],
    });
  });

  it.each([
    [2, ["Full Body A", "Full Body B"]],
    [3, ["Full Body A", "Full Body B", "Full Body C"]],
    [4, ["Upper A", "Lower A", "Upper B", "Lower B"]],
    [5, ["Upper", "Lower", "Push", "Pull", "Legs"]],
  ] as const)("has one Workout Template per training day: %i", (days, names) => {
    expect(build("commercial", "Hypertrophy", "beginner", days).workoutTemplates.map((t) => t.name)).toEqual(names);
  });

  it("carries the Goal Profile, and each slot the Exercise's name and Load Type", () => {
    const program = build("commercial", "Fat Loss", "beginner", 2);
    expect(program).toMatchObject({ name: "Starter Program", goalProfile: "Fat Loss", missingMuscles: [] });
    expect(program.workoutTemplates[0].slots[0]).toMatchObject({
      exerciseName: "Barbell Squat",
      loadType: "external",
      prescription: { rir: null, loadKg: null },
    });
  });

  const combinations = GOAL_PROFILES.flatMap((goal) =>
    TRAINING_EXPERIENCES.flatMap((experience) => TRAINING_DAYS.map((days) => [goal, experience, days] as const)),
  );

  /** What a Starter Program gets wrong for a gym with this Equipment and these Exercises; empty when nothing. */
  function faults(
    equipment: string[],
    exercises: StarterExercise[],
    goal: GoalProfile,
    experience: TrainingExperience,
    days: TrainingDays,
  ) {
    const program = starterProgram({
      goalProfile: goal,
      trainingExperience: experience,
      trainingDays: days,
      gymProfile: { equipment },
      exercises,
    });
    const excluded = new Set(exercises.filter((e) => e.excluded).map((e) => e.id));
    const can = (id: string) => !excluded.has(id) && performable(id, equipment, experience);
    const covered = Object.keys(MAJOR).filter((group) => Object.entries(HAND_VERIFIED).some(([id, [g]]) => g === group && can(id)));
    const { min, max } = activeTargets(goal, experience).hardSetsPerMusclePerWeek;
    const where = `${equipment.join("+")} ${goal} ${experience} ${days} days`;
    const outOfRange = Object.entries(weeklyHardSets(program)).flatMap(([group, sets]) =>
      (covered.includes(group) ? sets >= min && sets <= max : sets === 0) ? [] : [`${where}: ${group} has ${sets} Hard Sets`],
    );
    const unfit = program.workoutTemplates
      .flatMap((t) => t.slots)
      .filter((s) => !(s.exerciseId in HAND_VERIFIED) || !can(s.exerciseId))
      .map((s) => `${where}: ${s.exerciseId} cannot be done`);
    const empty = program.workoutTemplates.filter((t) => t.slots.length === 0).map((t) => `${where}: ${t.name} is empty`);
    const miscounted = program.workoutTemplates.length === days ? [] : [`${where}: ${program.workoutTemplates.length} templates`];
    const unnamed = Object.keys(MAJOR).filter((group) => !covered.includes(group));
    const misnamed = unnamed.join() === program.missingMuscles.join() ? [] : [`${where}: missing ${program.missingMuscles.join()}`];
    return [...outOfRange, ...unfit, ...empty, ...miscounted, ...misnamed];
  }

  it("may prescribe only strength Exercises of the library, each with the muscle group as prime mover", () => {
    const wrong = Object.entries(HAND_VERIFIED).filter(([id, [group]]) => {
      const e = library.find((x) => x.id === id);
      const enriched = BY_ID.has(id) ? (enrichments as unknown as Record<string, ExerciseEnrichment>)[id] : undefined;
      return !(
        e &&
        enriched &&
        (e.category === "strength" || e.category === "powerlifting") &&
        enriched.movementPattern !== "cardio" &&
        enriched.movementPattern !== "mobility" &&
        enriched.loadType !== "distance" &&
        e.primaryMuscles.some((m) => MAJOR[group].includes(m))
      );
    });
    expect(wrong).toEqual([]);
  });

  it.each(GYM_PROFILE_PRESETS.map((p) => p.id))(
    "covers each muscle it can, with only Exercises that can be done with the Gym Profile: %s",
    (preset) => {
      const { equipment } = presetSettings(preset);
      expect(combinations.flatMap(([goal, experience, days]) => faults(equipment, EXERCISES, goal, experience, days))).toEqual([]);
    },
  );

  /**
   * The groups no Starter Program covers, preset by preset, worked out by hand: the library has no Exercise for them that
   * can be done with the preset's Equipment at that Training Experience.
   */
  const NONE: string[] = [];
  const NO_EQUIPMENT = ["back", "hamstrings", "shoulders", "biceps", "calves"];
  const NO_EQUIPMENT_ADVANCED = ["back", "hamstrings", "biceps", "calves"];
  it.each([
    ["commercial", "beginner", NONE],
    ["commercial", "intermediate", NONE],
    ["commercial", "advanced", NONE],
    ["home-dumbbells", "beginner", NONE],
    ["home-dumbbells", "intermediate", NONE],
    ["home-dumbbells", "advanced", NONE],
    ["bodyweight", "beginner", NO_EQUIPMENT],
    ["bodyweight", "intermediate", NO_EQUIPMENT],
    ["bodyweight", "advanced", NO_EQUIPMENT_ADVANCED],
    ["blank", "beginner", NO_EQUIPMENT],
    ["blank", "intermediate", NO_EQUIPMENT],
    ["blank", "advanced", NO_EQUIPMENT_ADVANCED],
  ] as const)("leaves uncovered exactly these, with %s at %s", (preset, experience, uncovered) => {
    for (const goal of GOAL_PROFILES) {
      for (const days of TRAINING_DAYS) {
        const program = build(preset, goal, experience, days);
        const sets = weeklyHardSets(program);
        expect(Object.keys(sets).filter((group) => sets[group] === 0)).toEqual(uncovered);
        expect(program.missingMuscles).toEqual(uncovered);
      }
    }
  });

  /** The Equipment tags any prescribable Exercise needs, and those none does. */
  const NEEDED = [...new Set(Object.keys(HAND_VERIFIED).flatMap((id) => BY_ID.get(id)!.requiredEquipment!))].sort();
  const UNNEEDED = ["body only", "foam roll", "medicine ball", "other"];

  it("has these Equipment tags to tell Gym Profiles apart by", () => {
    expect(NEEDED).toEqual([
      "bands",
      "barbell",
      "cable",
      "dumbbell",
      "e-z curl bar",
      "exercise ball",
      "kettlebells",
      "machine",
      "pull-up bar",
    ]);
    expect([...NEEDED, ...UNNEEDED].sort()).toEqual([...new Set([...library.flatMap((e) => e.equipment ?? []), "pull-up bar"])].sort());
  });

  const subsets = NEEDED.reduce<string[][]>((all, tag) => [...all, ...all.map((subset) => [...subset, tag])], [[]]);

  it.each([
    ["the needed tags", []],
    ["those and the rest", UNNEEDED],
  ])(
    "is right for every combination of %s, at every Training Experience",
    (_, rest) => {
      const wrong = subsets.flatMap((subset) =>
        TRAINING_EXPERIENCES.flatMap((experience) =>
          // Two days prescribe both Exercises of a muscle; five give the narrowest Workout Templates.
          ([2, 5] as const).flatMap((days) => faults([...subset, ...rest], EXERCISES, "Hypertrophy", experience, days)),
        ),
      );
      expect(wrong.slice(0, 20)).toEqual([]);
    },
    60_000,
  );

  it.each(TRAINING_EXPERIENCES)("asks an expert Exercise of the advanced only: %s", (experience) => {
    const levels = new Set(
      subsets.flatMap((equipment) =>
        buildWith(equipment, experience).workoutTemplates.flatMap((t) => t.slots.map((s) => BY_ID.get(s.exerciseId)!.level)),
      ),
    );
    expect(levels.has("expert")).toBe(experience === "advanced");
  });

  function buildWith(equipment: string[], trainingExperience: TrainingExperience, trainingDays: TrainingDays = 2) {
    return starterProgram({
      goalProfile: "Hypertrophy",
      trainingExperience,
      trainingDays,
      gymProfile: { equipment },
      exercises: EXERCISES,
    });
  }

  it("gives full body days where a day of the split would have nothing to train", () => {
    const names = (equipment: string[]) => buildWith(equipment, "beginner", 5).workoutTemplates.map((t) => t.name);
    expect(names([])).toEqual(["Full Body A", "Full Body B", "Full Body C", "Full Body D", "Full Body E"]);
    // A row or a curl gives the pull day something to train, so the split stays.
    for (const tag of ["pull-up bar", "dumbbell", "e-z curl bar"]) expect(names([tag])).toEqual(["Upper", "Lower", "Push", "Pull", "Legs"]);
  });

  const equipmentOptions = [...NEEDED, ...UNNEEDED];
  const oftenPrescribed = [
    ...new Set(
      build("commercial", "Hypertrophy", "intermediate", 4)
        .workoutTemplates.flatMap((t) => t.slots)
        .map((s) => s.exerciseId),
    ),
  ];

  it("keeps to the Equipment and the Excluded Exercises whatever they are, and covers all that can be trained", () => {
    const inputs = fc.record({
      equipment: fc.subarray(equipmentOptions),
      excluded: fc.subarray(oftenPrescribed),
      goal: fc.constantFrom(...GOAL_PROFILES),
      experience: fc.constantFrom(...TRAINING_EXPERIENCES),
      days: fc.constantFrom(...TRAINING_DAYS),
    });
    fc.assert(
      fc.property(inputs, ({ equipment, excluded, goal, experience, days }) => {
        const exercises = EXERCISES.map((e) => (excluded.includes(e.id) ? { ...e, excluded: true } : e));
        expect(faults(equipment, exercises, goal, experience, days)).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  it("chooses from the hand-verified Exercises and no others", () => {
    expect(MAJOR_MUSCLES.flatMap((muscle) => [...muscle.choices]).sort()).toEqual(Object.keys(HAND_VERIFIED).sort());
  });

  /** An advanced user's Starter Program with every other verified Exercise of this one's muscle group Excluded. */
  function onlyChoice(id: string, equipment: string[]) {
    const group = HAND_VERIFIED[id][0];
    const others = new Set(Object.keys(HAND_VERIFIED).filter((other) => other !== id && HAND_VERIFIED[other][0] === group));
    const exercises = EXERCISES.map((e) => (others.has(e.id) ? { ...e, excluded: true } : e));
    const program = starterProgram({
      goalProfile: "Hypertrophy",
      trainingExperience: "advanced",
      trainingDays: 2,
      gymProfile: { equipment },
      exercises,
    });
    return program.workoutTemplates.flatMap((t) => t.slots.map((slot) => slot.exerciseId)).filter((x) => HAND_VERIFIED[x][0] === group);
  }

  // Every choice, not only the two a preset gets to: each is prescribed with its tags, and a fixture takes a full gym.
  it.each(Object.entries(HAND_VERIFIED))("prescribes %s only to whoever has what it needs", (id, [, fixture]) => {
    const tags = [...BY_ID.get(id)!.requiredEquipment!];
    const equipment = fixture === "" ? tags : [...new Set([...tags, "barbell", "cable", "machine"])];
    expect(onlyChoice(id, equipment)).toEqual([id, id]);
    // Its own tags are all there, so only the fixture can be what is missing.
    expect(onlyChoice(id, tags)).toEqual(fixture === "" || fullGym(tags) ? [id, id] : []);
  });

  it.each([
    ["no machines", ["barbell", "cable", "dumbbell", "e-z curl bar", "bands", "pull-up bar"]],
    ["no cable", ["barbell", "machine", "dumbbell", "e-z curl bar", "bands", "pull-up bar"]],
    ["no barbell", ["cable", "machine", "dumbbell", "e-z curl bar", "bands", "pull-up bar"]],
  ])("takes no bench, rack or other fixture from a gym short of a full one: %s", (_, equipment) => {
    const program = buildWith(equipment, "advanced");
    const fixtures = program.workoutTemplates.flatMap((t) => t.slots).filter((slot) => HAND_VERIFIED[slot.exerciseId][1] !== "");
    expect(fixtures).toEqual([]);
  });

  it("counts no balance drill as calf work for a Gym Profile with only other", () => {
    const program = buildWith(["other"], "intermediate");
    expect(program.missingMuscles).toContain("calves");
    expect(weeklyHardSets(program)["calves"]).toBe(0);
  });

  it.each(["beginner", "intermediate"] as const)(
    "lists shoulders as missing rather than asking a %s for an expert Exercise once the others are Excluded",
    (experience) => {
      const others = Object.keys(HAND_VERIFIED).filter((id) => HAND_VERIFIED[id][0] === "shoulders" && id !== "Handstand_Push-Ups");
      const program = starterProgram({
        goalProfile: "Muscular Endurance",
        trainingExperience: experience,
        trainingDays: 3,
        gymProfile: presetSettings("commercial"),
        exercises: EXERCISES.map((e) => (others.includes(e.id) ? { ...e, excluded: true } : e)),
      });
      expect(program.missingMuscles).toEqual(["shoulders"]);
    },
  );

  it("takes the next Exercise when the first choices of a muscle are all Excluded", () => {
    const preferred = ["Cable_Crunch", "Plank", "Crunches", "Reverse_Crunch"];
    const program = starterProgram({
      goalProfile: "Hypertrophy",
      trainingExperience: "beginner",
      trainingDays: 2,
      gymProfile: presetSettings("bodyweight"),
      exercises: EXERCISES.map((e) => (preferred.includes(e.id) ? { ...e, excluded: true } : e)),
    });
    expect(weeklyHardSets(program)["abdominals"]).toBe(6);
  });

  it("is the same for the same inputs, in whatever order the Exercises come", () => {
    const input: Omit<StarterProgramInput, "exercises"> = {
      goalProfile: "Hypertrophy",
      trainingExperience: "intermediate",
      trainingDays: 3,
      gymProfile: { equipment: ["kettlebells"] },
    };
    const first = starterProgram({ ...input, exercises: EXERCISES });
    expect(starterProgram({ ...input, exercises: EXERCISES })).toEqual(first);
    expect(starterProgram({ ...input, exercises: EXERCISES.toReversed() })).toEqual(first);
  });
});
