/** One of the library's two photos of an Exercise: 0 is the start of the movement, 1 its end. */
export interface FilterPhoto {
  exerciseId: string;
  position: 0 | 1;
}

const photo = (exerciseId: string, position: 0 | 1): FilterPhoto => ({ exerciseId, position });

/**
 * The photo that stands for each muscle among the filters: of an Exercise that trains it first of all, and, of those, one where a
 * square cut from the middle still shows the body part at work. Chosen by eye; it says nothing of which Exercise is best.
 */
export const MUSCLE_PHOTOS: Readonly<Record<string, FilterPhoto>> = {
  abdominals: photo("Sit-Up", 1),
  abductors: photo("Thigh_Abductor", 1),
  adductors: photo("Thigh_Adductor", 1),
  biceps: photo("Concentration_Curls", 1),
  calves: photo("Seated_Calf_Raise", 0),
  chest: photo("Dumbbell_Bench_Press", 1),
  forearms: photo("Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench", 0),
  glutes: photo("Barbell_Hip_Thrust", 1),
  hamstrings: photo("Lying_Leg_Curls", 1),
  lats: photo("Pullups", 0),
  "lower back": photo("Hyperextensions_Back_Extensions", 1),
  "middle back": photo("One-Arm_Dumbbell_Row", 1),
  neck: photo("Seated_Head_Harness_Neck_Resistance", 1),
  quadriceps: photo("Leg_Extensions", 1),
  shoulders: photo("Dumbbell_Shoulder_Press", 0),
  traps: photo("Barbell_Shrug", 1),
  triceps: photo("Tricep_Dumbbell_Kickback", 0),
};

/** The same for each kind of Equipment: an Exercise done with it, where it is in sight. */
export const EQUIPMENT_PHOTOS: Readonly<Record<string, FilterPhoto>> = {
  bands: photo("Band_Pull_Apart", 1),
  barbell: photo("Barbell_Deadlift", 0),
  "body only": photo("Pushups", 0),
  cable: photo("Cable_Crossover", 0),
  dumbbell: photo("Dumbbell_Shoulder_Press", 0),
  "e-z curl bar": photo("Spider_Curl", 1),
  "exercise ball": photo("Exercise_Ball_Crunch", 0),
  "foam roll": photo("Quadriceps-SMR", 0),
  kettlebells: photo("Alternating_Renegade_Row", 0),
  machine: photo("Butterfly", 1),
  "medicine ball": photo("Supine_Chest_Throw", 0),
  other: photo("Trap_Bar_Deadlift", 0),
  "pull-up bar": photo("Pullups", 1),
};
