/**
 * The choices a Starter Program is built from, as data. Which muscles count as major follows WHO 2020 ("all major
 * muscle groups": legs, hips, back, abdomen, chest, shoulders, arms; Bull FC et al., Br J Sports Med 54:1451-1462), in
 * the library's muscle names, with `lats` and `middle back` together as the back. Which Workout Templates a number of
 * training days gives and which Exercises are preferred are editorial: no cited source ranks them.
 */

/** In the order a Workout Template trains them. `muscles` are the library's names for the primary muscle. */
export const MAJOR_MUSCLES = [
  {
    name: "quadriceps",
    muscles: ["quadriceps"],
    preferred: [
      "Barbell_Squat",
      "Leg_Press",
      "Dumbbell_Squat",
      "Goblet_Squat",
      "Hack_Squat",
      "Leg_Extensions",
      "Squats_-_With_Bands",
      "Bodyweight_Squat",
      "Bodyweight_Walking_Lunge",
    ],
  },
  {
    name: "chest",
    muscles: ["chest"],
    preferred: [
      "Barbell_Bench_Press_-_Medium_Grip",
      "Incline_Dumbbell_Press",
      "Dumbbell_Bench_Press",
      "Machine_Bench_Press",
      "Cable_Chest_Press",
      "Bench_Press_-_With_Bands",
      "Alternating_Floor_Press",
      "Pushups",
      "Incline_Push-Up",
    ],
  },
  {
    name: "back",
    muscles: ["lats", "middle back"],
    // A pull from above, then a row, so that the two Exercises of a week train the whole back.
    preferred: [
      "Wide-Grip_Lat_Pulldown",
      "Bent_Over_Barbell_Row",
      "Pullups",
      "Seated_Cable_Rows",
      "Bent_Over_Two-Dumbbell_Row",
      "Chin-Up",
      "Leverage_High_Row",
      "Two-Arm_Kettlebell_Row",
      "Inverted_Row",
    ],
  },
  {
    name: "hamstrings",
    muscles: ["hamstrings"],
    preferred: [
      "Romanian_Deadlift",
      "Lying_Leg_Curls",
      "Stiff-Legged_Dumbbell_Deadlift",
      "Seated_Leg_Curl",
      "Kettlebell_One-Legged_Deadlift",
      "Band_Good_Morning",
      "Natural_Glute_Ham_Raise",
      "Floor_Glute-Ham_Raise",
    ],
  },
  {
    name: "shoulders",
    muscles: ["shoulders"],
    preferred: [
      "Standing_Military_Press",
      "Side_Lateral_Raise",
      "Dumbbell_Shoulder_Press",
      "Machine_Shoulder_Military_Press",
      "Cable_Shoulder_Press",
      "Kettlebell_Seated_Press",
      "Shoulder_Press_-_With_Bands",
      // The library's only bodyweight Exercise with the shoulders as prime mover.
      "Handstand_Push-Ups",
    ],
  },
  {
    name: "glutes",
    muscles: ["glutes"],
    preferred: [
      "Barbell_Hip_Thrust",
      "Pull_Through",
      "Barbell_Glute_Bridge",
      "Hip_Extension_with_Bands",
      "Butt_Lift_Bridge",
      "Single_Leg_Glute_Bridge",
    ],
  },
  {
    name: "biceps",
    muscles: ["biceps"],
    preferred: ["Barbell_Curl", "Hammer_Curls", "Dumbbell_Bicep_Curl", "EZ-Bar_Curl", "Standing_Biceps_Cable_Curl", "Machine_Bicep_Curl"],
  },
  {
    name: "triceps",
    muscles: ["triceps"],
    preferred: [
      "Triceps_Pushdown",
      "Standing_Dumbbell_Triceps_Extension",
      "Close-Grip_Barbell_Bench_Press",
      "Machine_Triceps_Extension",
      "Kettlebell_Overhead_Triceps_Extension",
      "Band_Skull_Crusher",
      "Bench_Dips",
      "Push-Ups_-_Close_Triceps_Position",
      "Dips_-_Triceps_Version",
    ],
  },
  {
    name: "calves",
    muscles: ["calves"],
    preferred: [
      "Standing_Calf_Raises",
      "Seated_Calf_Raise",
      "Standing_Barbell_Calf_Raise",
      "Standing_Dumbbell_Calf_Raise",
      "Calf_Raises_-_With_Bands",
    ],
  },
  {
    name: "abdominals",
    muscles: ["abdominals"],
    preferred: ["Cable_Crunch", "Plank", "Crunches", "Reverse_Crunch"],
  },
] as const;

export type MajorMuscle = (typeof MAJOR_MUSCLES)[number]["name"];

const UPPER: readonly MajorMuscle[] = ["chest", "back", "shoulders", "biceps", "triceps"];
const LOWER: readonly MajorMuscle[] = ["quadriceps", "hamstrings", "glutes", "calves", "abdominals"];
const FULL_BODY: readonly MajorMuscle[] = MAJOR_MUSCLES.map((m) => m.name);

interface TemplateOutline {
  name: string;
  trains: readonly MajorMuscle[];
}

const fullBody = (name: string): TemplateOutline => ({ name: `Full Body ${name}`, trains: FULL_BODY });
const upper = (name: string): TemplateOutline => ({ name, trains: UPPER });
const lower = (name: string): TemplateOutline => ({ name, trains: LOWER });

/** One Workout Template per training day, each muscle trained in at least two of them. */
export const TEMPLATES_BY_TRAINING_DAYS = {
  2: [fullBody("A"), fullBody("B")],
  3: [fullBody("A"), fullBody("B"), fullBody("C")],
  4: [upper("Upper A"), lower("Lower A"), upper("Upper B"), lower("Lower B")],
  5: [
    upper("Upper"),
    lower("Lower"),
    { name: "Push", trains: ["chest", "shoulders", "triceps"] },
    { name: "Pull", trains: ["back", "biceps"] },
    lower("Legs"),
  ],
} satisfies Record<number, readonly TemplateOutline[]>;
