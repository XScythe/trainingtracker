/**
 * The Exercises most people look for, by the library's primary muscle, the most common first, each with the other names it goes by.
 * The library has 876 Exercises and no measure of how common one is, so this ranking is editorial: for each muscle the lifts that
 * beginner programmes are built from (every first choice of a Starter Program is one), with a barbell, dumbbell, cable or machine and
 * bodyweight version where there is one, so that some of them suit any Gym Profile. It decides only what is listed first, never what
 * is listed. A name here is one people search by that the library's own name does not hold.
 */
type Staple = readonly [id: string, ...alsoCalled: string[]];

const STAPLES: readonly (readonly Staple[])[] = [
  // Quadriceps
  [
    ["Barbell_Squat", "back squat"],
    ["Leg_Press"],
    ["Goblet_Squat"],
    ["Leg_Extensions", "knee extension"],
    ["Dumbbell_Lunges"],
    ["Hack_Squat"],
    ["Bodyweight_Squat", "air squat"],
    ["Split_Squat_with_Dumbbells", "bulgarian split squat"],
    ["Front_Barbell_Squat"],
    ["Smith_Machine_Squat"],
    ["Dumbbell_Squat"],
    ["Barbell_Lunge"],
    ["Bodyweight_Walking_Lunge"],
    ["Trap_Bar_Deadlift", "hex bar deadlift"],
  ],
  // Chest
  [
    ["Barbell_Bench_Press_-_Medium_Grip", "flat bench"],
    ["Dumbbell_Bench_Press"],
    ["Incline_Dumbbell_Press", "incline dumbbell bench press"],
    ["Pushups", "press up"],
    ["Machine_Bench_Press"],
    ["Butterfly", "pec deck", "fly machine"],
    ["Cable_Crossover", "cable fly"],
    ["Barbell_Incline_Bench_Press_-_Medium_Grip"],
    ["Dumbbell_Flyes"],
    ["Dips_-_Chest_Version"],
    ["Leverage_Chest_Press", "hammer strength"],
    ["Smith_Machine_Bench_Press"],
    ["Cable_Chest_Press"],
  ],
  // Lats
  [
    ["Wide-Grip_Lat_Pulldown", "pulldown machine"],
    ["Pullups"],
    ["Chin-Up"],
    ["Close-Grip_Front_Lat_Pulldown"],
    ["Straight-Arm_Pulldown"],
    ["Band_Assisted_Pull-Up"],
    ["V-Bar_Pulldown"],
  ],
  // Shoulders
  [
    ["Standing_Military_Press", "overhead press", "barbell shoulder press"],
    ["Side_Lateral_Raise", "side raise"],
    ["Dumbbell_Shoulder_Press", "overhead press"],
    ["Face_Pull"],
    ["Machine_Shoulder_Military_Press", "shoulder press machine", "overhead press"],
    ["Arnold_Dumbbell_Press"],
    ["Reverse_Flyes", "rear delt fly"],
    ["Reverse_Machine_Flyes", "rear delt machine", "reverse pec deck"],
    ["Front_Dumbbell_Raise"],
    ["Barbell_Shoulder_Press", "overhead press"],
  ],
  // Lower back
  [["Barbell_Deadlift", "conventional deadlift"], ["Hyperextensions_Back_Extensions"], ["Rack_Pulls"], ["Superman"]],
  // Hamstrings
  [
    ["Romanian_Deadlift"],
    ["Lying_Leg_Curls", "hamstring curl"],
    ["Seated_Leg_Curl", "hamstring curl"],
    ["Stiff-Legged_Dumbbell_Deadlift", "dumbbell romanian deadlift"],
    ["Sumo_Deadlift"],
    ["Good_Morning"],
    ["One-Arm_Kettlebell_Swings"],
  ],
  // Middle back
  [
    ["Seated_Cable_Rows"],
    ["Bent_Over_Barbell_Row"],
    ["One-Arm_Dumbbell_Row", "single arm row"],
    ["T-Bar_Row_with_Handle"],
    ["Bent_Over_Two-Dumbbell_Row"],
    ["Leverage_High_Row", "row machine"],
    ["Inverted_Row"],
  ],
  // Glutes
  [["Barbell_Hip_Thrust"], ["Barbell_Glute_Bridge"], ["Butt_Lift_Bridge", "bodyweight glute bridge"], ["Glute_Kickback"], ["Pull_Through"]],
  // Biceps
  [
    ["Dumbbell_Bicep_Curl"],
    ["Hammer_Curls"],
    ["Barbell_Curl"],
    ["EZ-Bar_Curl"],
    ["Preacher_Curl"],
    ["Standing_Biceps_Cable_Curl"],
    ["Incline_Dumbbell_Curl"],
    ["Concentration_Curls"],
    ["Machine_Bicep_Curl"],
  ],
  // Triceps
  [
    ["Triceps_Pushdown"],
    ["Triceps_Pushdown_-_Rope_Attachment"],
    ["EZ-Bar_Skullcrusher"],
    ["Standing_Dumbbell_Triceps_Extension", "overhead triceps extension"],
    ["Close-Grip_Barbell_Bench_Press"],
    ["Dips_-_Triceps_Version"],
    ["Bench_Dips"],
    ["Tricep_Dumbbell_Kickback"],
    ["Machine_Triceps_Extension"],
  ],
  // Abdominals
  [
    ["Plank"],
    ["Crunches"],
    ["Hanging_Leg_Raise", "hanging knee raise"],
    ["Cable_Crunch"],
    ["Russian_Twist"],
    ["Ab_Roller", "ab wheel"],
    ["Sit-Up"],
    ["Dead_Bug"],
    ["Side_Bridge", "side plank"],
    ["Mountain_Climbers"],
  ],
  // Calves
  [["Standing_Calf_Raises"], ["Seated_Calf_Raise"], ["Calf_Press_On_The_Leg_Press_Machine"], ["Standing_Dumbbell_Calf_Raise"]],
  // Traps, forearms, abductors and adductors
  [
    ["Dumbbell_Shrug"],
    ["Farmers_Walk", "farmer carry"],
    ["Thigh_Abductor", "hip abduction machine"],
    ["Thigh_Adductor", "hip adduction machine"],
    ["Barbell_Shrug"],
    ["Upright_Barbell_Row"],
    ["Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench"],
  ],
  // Cardio
  [
    ["Running_Treadmill"],
    ["Bicycling_Stationary", "exercise bike", "spin bike"],
    ["Rowing_Stationary", "rowing machine", "rower", "erg"],
    ["Elliptical_Trainer", "cross trainer"],
    ["Walking_Treadmill"],
    ["Stairmaster", "stair climber"],
    ["Rope_Jumping", "skipping"],
    ["Bicycling", "cycling"],
    ["Trail_Running_Walking"],
  ],
];

/** The first of each muscle, then the second of each, and so on: the top of the list then holds a whole body, not one muscle. */
const ranked: Staple[] = Array.from({ length: Math.max(...STAPLES.map((of) => of.length)) }, (_, place) =>
  STAPLES.flatMap((of) => (of[place] ? [of[place]] : [])),
).flat();

const RANKS = new Map(ranked.map(([id], rank) => [id, rank]));
const NAMES = new Map(ranked.map(([id, ...alsoCalled]) => [id, alsoCalled]));

/** Where an Exercise stands among the common ones, 0 for the first; null for one that is not. */
export const stapleRank = (exerciseId: string): number | null => RANKS.get(exerciseId) ?? null;

/** The other names an Exercise is searched by. */
export const alsoCalled = (exerciseId: string): readonly string[] => NAMES.get(exerciseId) ?? [];

export const STAPLE_COUNT = ranked.length;
