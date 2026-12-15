import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import enrichments from "../../assets/exercise-enrichment.json";
import library from "../../assets/free-exercise-db/exercises.json";
import type { ExerciseEnrichment } from "./exercise-enrichment";
import { supportsExercise } from "./exercise-metadata";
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

const EXERCISES: StarterExercise[] = library.map((e) => ({
  ...e,
  ...(enrichments as unknown as Record<string, ExerciseEnrichment>)[e.id],
  excluded: false,
}));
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

/** The groups a Gym Profile can train at all: a supported, not Excluded strength Exercise has one of them as prime mover. */
const trainable = (equipment: string[], exercises: StarterExercise[]) =>
  Object.keys(MAJOR).filter((group) =>
    exercises.some(
      (e) =>
        !e.excluded &&
        (e.category === "strength" || e.category === "powerlifting") &&
        e.movementPattern !== "cardio" &&
        e.movementPattern !== "mobility" &&
        e.loadType !== "distance" &&
        e.primaryMuscles.some((m) => MAJOR[group].includes(m)) &&
        supportsExercise({ equipment }, e),
    ),
  );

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
  ["bodyweight Muscular Endurance beginner 2", "Full Body A", "Inverted_Row", 2, "12–20 reps", 75, "only"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body A", "Handstand_Push-Ups", 2, "12–20 reps", 75, "only"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body A", "Plank", 2, "30–60 seconds", 75, "time held"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body B", "Bodyweight_Walking_Lunge", 2, "12–20 reps", 75, "bodyweight, second"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body B", "Incline_Push-Up", 2, "12–20 reps", 75, "second"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body B", "Inverted_Row", 2, "12–20 reps", 75, "only, again"],
  ["bodyweight Muscular Endurance beginner 2", "Full Body B", "Floor_Glute-Ham_Raise", 2, "12–20 reps", 75, "second"],
  // General Fitness advanced: 6–15 reps, rest 1.5–3 min (2:15), 8 sets = 4 + 4.
  ["home General Fitness advanced 5", "Upper", "Incline_Dumbbell_Press", 4, "6–15 reps", 135, "frequency, first"],
  ["home General Fitness advanced 5", "Upper", "Bent_Over_Two-Dumbbell_Row", 4, "6–15 reps", 135, "first"],
  ["home General Fitness advanced 5", "Lower", "Dumbbell_Squat", 4, "6–15 reps", 135, "first"],
  ["home General Fitness advanced 5", "Lower", "Standing_Dumbbell_Calf_Raise", 4, "6–15 reps", 135, "only"],
  ["home General Fitness advanced 5", "Push", "Dumbbell_Bench_Press", 4, "6–15 reps", 135, "frequency, second"],
  ["home General Fitness advanced 5", "Push", "Dumbbell_Shoulder_Press", 4, "6–15 reps", 135, "second"],
  ["home General Fitness advanced 5", "Push", "Bench_Dips", 4, "6–15 reps", 135, "second"],
  ["home General Fitness advanced 5", "Pull", "Inverted_Row", 4, "6–15 reps", 135, "second"],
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
    const covered = trainable(equipment, exercises);
    const { min, max } = activeTargets(goal, experience).hardSetsPerMusclePerWeek;
    const where = `${goal} ${experience} ${days} days`;
    const outOfRange = Object.entries(weeklyHardSets(program)).flatMap(([group, sets]) =>
      (covered.includes(group) ? sets >= min && sets <= max : sets === 0) ? [] : [`${where}: ${group} has ${sets} Hard Sets`],
    );
    const excluded = new Set(exercises.filter((e) => e.excluded).map((e) => e.id));
    const unfit = program.workoutTemplates
      .flatMap((t) => t.slots)
      .filter((s) => excluded.has(s.exerciseId) || !supportsExercise({ equipment }, BY_ID.get(s.exerciseId)!))
      .map((s) => `${where}: ${s.exerciseId} is Excluded or unsupported`);
    const unnamed = Object.keys(MAJOR).filter((group) => !covered.includes(group));
    const misnamed = unnamed.join() === program.missingMuscles.join() ? [] : [`${where}: missing ${program.missingMuscles.join()}`];
    return [...outOfRange, ...unfit, ...misnamed];
  }

  it.each(GYM_PROFILE_PRESETS.map((p) => p.id))(
    "covers each major muscle within the weekly Hard Set range, with only supported Exercises: %s",
    (preset) => {
      const { equipment } = presetSettings(preset);
      expect(combinations.flatMap(([goal, experience, days]) => faults(equipment, EXERCISES, goal, experience, days))).toEqual([]);
    },
  );

  it("works with bodyweight only, naming the muscles no library Exercise can train that way", () => {
    const programs = combinations.map(([goal, experience, days]) => build("bodyweight", goal, experience, days));
    expect(new Set(programs.map((p) => p.missingMuscles.join()))).toEqual(new Set(["biceps,calves"]));
    expect(programs.flatMap((p) => p.workoutTemplates).filter((t) => t.slots.length === 0)).toEqual([]);
  });

  const equipmentOptions = presetSettings("commercial").equipment;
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

  it("takes another supported Exercise when every preferred one of a muscle is Excluded", () => {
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
