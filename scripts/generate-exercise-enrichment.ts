// One-off generator: bun scripts/generate-exercise-enrichment.ts
// Writes assets/exercise-enrichment.json. The output is checked in and reviewed; the app never runs this.
import { writeFileSync } from "node:fs";
import type { EquipmentCategory, ExerciseEnrichment, LoadType, MovementPattern } from "../src/domain/exercise-enrichment";

interface Source {
  id: string;
  name: string;
  force: string | null;
  mechanic: string | null;
  equipment: string | null;
  category: string;
  primaryMuscles: string[];
}

import { cuesFor } from "./exercise-cues";
import exercises from "../assets/free-exercise-db/exercises.json";

const source: Source[] = exercises;

const EQUIPMENT: Record<string, EquipmentCategory> = {
  barbell: "barbell",
  "e-z curl bar": "barbell",
  dumbbell: "dumbbell",
  kettlebells: "kettlebell",
  machine: "machine",
  cable: "cable",
  "body only": "bodyweight",
  bands: "band",
  "medicine ball": "ball",
  "exercise ball": "ball",
  "foam roll": "other",
  other: "other",
};

const has = (name: string, re: RegExp) => re.test(name.toLowerCase());

/** What the rules below get wrong, read off the instructions: the name says too little, or says something else. */
const PATTERNS: Partial<Record<MovementPattern, string>> = {
  isolation:
    "Air_Bike Bottoms_Up Butt-Ups Cocoons Elbow_to_Knee Exercise_Ball_Pull-In Flat_Bench_Leg_Pull-In Flutter_Kicks Hanging_Pike Hip_Flexion_with_Band Isometric_Wipers Leg_Pull-In Monster_Walk Mountain_Climbers Otis-Up Reverse_Machine_Flyes Reverse_Flyes Reverse_Flyes_With_External_Rotation Back_Flyes_-_With_Bands Cable_Rear_Delt_Fly Seated_Flat_Bench_Leg_Pull-In Side_Jackknife Sled_Reverse_Flye Spider_Crawl Wind_Sprints Calf_Press_On_The_Leg_Press_Machine Wrist_Rotations_with_Straight_Bar",
  rotation: "Cable_Judo_Flip Landmine_180s Spell_Caster Standing_Cable_Lift Oblique_Crunches Cross-Body_Crunch Bent_Press",
  "anti-rotation": "Side_Bridge Suspended_Fallout Push_Up_to_Side_Plank",
  hinge:
    "Atlas_Stone_Trainer Atlas_Stones Keg_Load Power_Stairs Tire_Flip Wide_Stance_Stiff_Legs Kettlebell_Pass_Between_The_Legs Hip_Lift_with_Band Physioball_Hip_Bridge Butt_Lift_Bridge Hip_Extension_with_Bands Hyperextensions_Back_Extensions Hyperextensions_With_No_Hyperextension_Bench Weighted_Ball_Hyperextension Reverse_Hyperextension Sandbag_Load",
  "horizontal pull": "Incline_Bench_Pull",
  "vertical pull": "Mixed_Grip_Chin",
  "horizontal push": "Smith_Machine_Decline_Press Board_Press Close-Grip_Dumbbell_Press Close-Grip_EZ-Bar_Press Pin_Presses JM_Press",
  "vertical push": "Kettlebell_Thruster",
  squat:
    "Alternate_Leg_Diagonal_Bound Bench_Sprint Box_Skip Double_Leg_Butt_Kick Front_Cone_Hops_or_hurdle_hops Hurdle_Hops Lateral_Bound Lateral_Cone_Hops Quick_Leap Side_Hop-Sprint Side_to_Side_Box_Shuffle Single-Leg_Hop_Progression Single-Leg_Lateral_Hop Single_Leg_Butt_Kick Single_Leg_Push-off Front_Squat_Clean_Grip",
  lunge:
    "Carioca_Quick_Step Fast_Skipping Linear_3-Part_Start_Technique Linear_Acceleration_Wall_Drill Moving_Claw_Series Single-Cone_Sprint_Drill Step-up_with_Knee_Raise",
  carry: "Backward_Drag Bear_Crawl_Sled_Drags Sled_Drag_-_Harness Sled_Overhead_Backward_Walk Sled_Push Conans_Wheel",
};
const PATTERN_OF = new Map(
  Object.entries(PATTERNS).flatMap(([of, ids]) => ids.split(" ").map((id) => [id, of as MovementPattern] as const)),
);

function pattern(e: Source): MovementPattern {
  const known = PATTERN_OF.get(e.id);
  if (known) return known;
  const n = e.name;
  const muscle = e.primaryMuscles[0];
  if (e.category === "cardio") return "cardio";
  if (e.category === "stretching") return "mobility";
  if (has(n, /carry|farmer|suitcase|yoke|walk/) && e.category === "strongman") return "carry";
  if (has(n, /carry|farmer'?s walk|yoke/)) return "carry";
  if (has(n, /pallof|anti-rotation|plank|bird dog|dead bug|ab wheel|ab roller|rollout/)) return "anti-rotation";
  if (has(n, /twist|woodchop|wood chop|windmill|russian|rotation|rotational/)) return "rotation";
  if (has(n, /curl|extension|crunch|sit-up|raise|shrug|upright row|cable lift|throw|kickback/)) return "isolation";
  if (has(n, /lunge|split squat|step[- ]up|bulgarian|stride/)) return "lunge";
  if (
    has(
      n,
      /deadlift|good morning|hip thrust|glute bridge|swing|romanian|pull[- ]through|back extension|hyperextension|hamstring curl|clean|snatch|rack pull/,
    )
  )
    return "hinge";
  if (has(n, /push[- ]?up.*jump/)) return "horizontal push";
  if (has(n, /squat|leg press|hack|thruster|wall sit|jump/)) return "squat";
  if (has(n, /pull[- ]?up|chin[- ]?up|pulldown|pull-down|lat pull|muscle[- ]up/)) return "vertical pull";
  if (has(n, /overhead press|shoulder press|military press|push press|arnold|jerk|handstand|pike push/)) return "vertical push";
  if (has(n, /row|face pull|reverse fly|rear delt|seated cable/)) return "horizontal pull";
  if (has(n, /bench|push[- ]?up|chest press|dip|fly|flye|crossover|floor press|pec deck/)) return "horizontal push";
  if (e.mechanic === "isolation") return "isolation";
  if (e.mechanic === "compound") {
    if (e.force === "pull") return muscle === "lats" ? "vertical pull" : "horizontal pull";
    if (e.force === "push") return muscle === "shoulders" || muscle === "triceps" ? "vertical push" : "horizontal push";
    if (muscle === "quadriceps") return "squat";
    if (muscle === "hamstrings" || muscle === "glutes" || muscle === "lower back") return "hinge";
  }
  return "isolation";
}

/** Held for a time, though the name does not say so. */
const HELD = new Set("Balance_Board Battling_Ropes Crucifix Plate_Pinch Side_Bridge".split(" "));
/** One set takes the sides in turn, a rep each, though the name of most does not say so. A Dead Bug does too, but slowly. */
const ALTERNATING = new Set(
  "Air_Bike Alternate_Heel_Touchers Cross-Body_Crunch Flutter_Kicks Oblique_Crunches Russian_Twist Spider_Crawl".split(" "),
);
/** Done with the body's own weight, on or against something that is listed as the equipment. */
const OWN_WEIGHT = new Set(
  "Ab_Roller Ball_Leg_Curl Bench_Sprint Bodyweight_Flyes Bodyweight_Mid_Row Box_Jump_Multiple_Response Box_Skip Depth_Jump_Leap Dips_-_Chest_Version Downward_Facing_Balance Exercise_Ball_Crunch Exercise_Ball_Pull-In Front_Box_Jump Front_Cone_Hops_or_hurdle_hops Gironda_Sternum_Chins Glute_Ham_Raise Hurdle_Hops Hyperextensions_Back_Extensions Incline_Push-Up_Depth_Jump Inverted_Row_with_Straps Isometric_Wipers Kipping_Muscle_Up Knee_Hip_Raise_On_Parallel_Bars Lateral_Box_Jump Lateral_Cone_Hops Linear_Depth_Jump London_Bridges Mixed_Grip_Chin Muscle_Up One_Arm_Chin-Up Parallel_Bar_Dip Physioball_Hip_Bridge Platform_Hamstring_Slides Plyo_Kettlebell_Pushups Push-Ups_With_Feet_On_An_Exercise_Ball Push_Up_to_Side_Plank Quick_Leap Ring_Dips Rocky_Pull-Ups_Pulldowns Rope_Climb Side_Hop-Sprint Side_To_Side_Chins Side_to_Side_Box_Shuffle Single-Cone_Sprint_Drill Single-Leg_Hop_Progression Single-Leg_Lateral_Hop Single-Leg_Stride_Jump Single_Leg_Push-off Stride_Jump_Crossover Suspended_Fallout Suspended_Push-Up Suspended_Reverse_Crunch Suspended_Row Suspended_Split_Squat".split(
    " ",
  ),
);

function loadType(e: Source, cats: EquipmentCategory[]): LoadType {
  if (HELD.has(e.id)) return "time";
  if (OWN_WEIGHT.has(e.id)) return "bodyweight";
  const n = e.name.toLowerCase();
  if (e.category === "cardio") return /run|walk|row|cycl|bike|jog|elliptical|stair|treadmill/.test(n) ? "distance" : "time";
  if (e.category === "stretching" || (/plank|hold|wall sit|isometric|\bhang\b|static/.test(n) && !/clean|snatch/.test(n))) return "time";
  if (/assisted/.test(n)) return "assisted";
  if (/weighted/.test(n) && !/jump/.test(n)) return "bodyweight";
  if (cats.length === 1 && cats[0] === "bodyweight") return "bodyweight";
  if (cats.length === 1 && cats[0] === "other" && !e.equipment) return "bodyweight";
  return "external";
}

const BAR_EXERCISES = new Set(
  "Chin-Up Gironda_Sternum_Chins Gorilla_Chin_Crunch Hanging_Leg_Raise Hanging_Pike Mixed_Grip_Chin One_Arm_Chin-Up One_Handed_Hang Rocky_Pull-Ups_Pulldowns Scapular_Pull-Up Side_To_Side_Chins V-Bar_Pullup Weighted_Pull_Ups Wide-Grip_Rear_Pull-Up Wind_Sprints Pullups Band_Assisted_Pull-Up".split(
    " ",
  ),
);
const BAND_EXERCISES = new Set(
  "Box_Squat_with_Bands Close-Grip_EZ-Bar_Curl_with_Band Deadlift_with_Bands Rack_Pull_with_Bands Reverse_Band_Bench_Press Reverse_Band_Box_Squat Reverse_Band_Deadlift Reverse_Band_Power_Squat Reverse_Band_Sumo_Deadlift Seated_Band_Hamstring_Curl Speed_Box_Squat Squat_with_Bands Sumo_Deadlift_with_Bands Weighted_Sit-Ups_-_With_Bands Band_Assisted_Pull-Up".split(
    " ",
  ),
);

// Raw "other" is incidental for these (a band or towel, the bar itself); the other bar and band rows need real extra gear
// (dip belt and weight, bench), so they keep "other".
const INCIDENTAL_OTHER = new Set(
  "Band_Assisted_Pull-Up Gironda_Sternum_Chins Mixed_Grip_Chin One_Arm_Chin-Up One_Handed_Hang Rocky_Pull-Ups_Pulldowns Side_To_Side_Chins".split(
    " ",
  ),
);

// Hand-verified from the bundled instructions: the bar tags (a Gym Profile's Equipment) that satisfy the barbell category
// when they differ from the Exercise's listed equipment tag.
const EZ = ["e-z curl bar"];
const EITHER_BAR = ["barbell", "e-z curl bar"];
const BAR_TAGS: Record<string, string[]> = {
  "Close-Grip_EZ_Bar_Curl": EZ,
  Decline_EZ_Bar_Triceps_Extension: EZ,
  Preacher_Curl: EZ,
  "Lying_Close-Grip_Barbell_Triceps_Extension_Behind_The_Head": EITHER_BAR,
  Lying_High_Bench_Barbell_Curl: EITHER_BAR,
  "Seated_Close-Grip_Concentration_Barbell_Curl": EITHER_BAR,
  Standing_Overhead_Barbell_Triceps_Extension: EITHER_BAR,
  "Lying_Close-Grip_Barbell_Triceps_Press_To_Chin": EITHER_BAR,
  Lying_Triceps_Press: EITHER_BAR,
  Spider_Curl: ["barbell"],
};

// Hand-verified: the instructions of these bar Exercises need a bench (flat, decline or preacher) on top of the bar.
const BENCH_EXERCISES = new Set(
  "Barbell_Curls_Lying_Against_An_Incline Decline_EZ_Bar_Triceps_Extension EZ-Bar_Skullcrusher Incline_Barbell_Triceps_Extension Reverse_Barbell_Preacher_Curls Preacher_Curl Lying_Close-Grip_Barbell_Triceps_Extension_Behind_The_Head Lying_High_Bench_Barbell_Curl Seated_Close-Grip_Concentration_Barbell_Curl Lying_Close-Grip_Barbell_Triceps_Press_To_Chin Lying_Triceps_Press Spider_Curl".split(
    " ",
  ),
);

/** Sources in `src/domain/body-weight-share.ts`; a sprint or a jump is no load × reps, so it moves none. */
const SHARES: Record<string, string> = {
  "1": "Dips_-_Chest_Version Dips_-_Triceps_Version Gorilla_Chin_Crunch Parallel_Bar_Dip Ring_Dips",
  "0.7": "Decline_Push-Up Push-Ups_With_Feet_Elevated Push-Ups_With_Feet_On_An_Exercise_Ball",
  "0.6": "Floor_Glute-Ham_Raise Glute_Ham_Raise Isometric_Wipers Natural_Glute_Ham_Raise",
  "0.5":
    "Body-Up Body_Tricep_Press Incline_Push-Up Incline_Push-Up_Close-Grip Incline_Push-Up_Medium Incline_Push-Up_Reverse_Grip Incline_Push-Up_Wide",
  "0": "Carioca_Quick_Step Fast_Skipping Linear_3-Part_Start_Technique Linear_Acceleration_Wall_Drill Moving_Claw_Series Single-Cone_Sprint_Drill",
};
const SHARE_OF = new Map(Object.entries(SHARES).flatMap(([share, ids]) => ids.split(" ").map((id) => [id, Number(share)] as const)));
/** Only for one that moves the body weight, and only where its Movement Pattern does not already say it. */
function shareOf(e: Source): { bodyWeightShare?: number } {
  const share = e.category === "plyometrics" && !/push/i.test(e.name) ? 0 : SHARE_OF.get(e.id);
  return share === undefined ? {} : { bodyWeightShare: share };
}

const known = new Set(source.map((e) => e.id));
for (const id of [...PATTERN_OF.keys(), ...HELD, ...OWN_WEIGHT, ...ALTERNATING, ...SHARE_OF.keys()])
  if (!known.has(id)) throw new Error(`no Exercise ${id}`);

const out: Record<string, ExerciseEnrichment> = {};
for (const e of source) {
  const cats = /band assisted/i.test(e.name) ? ["band" as const] : [EQUIPMENT[e.equipment ?? "body only"] ?? "other"];
  const mp = pattern(e);
  out[e.id] = {
    movementPattern: mp,
    equipmentCategories: [
      ...cats.filter((c) => c !== "other" || !INCIDENTAL_OTHER.has(e.id)),
      ...(BENCH_EXERCISES.has(e.id) ? ["other" as const] : []),
      ...(BAND_EXERCISES.has(e.id) && !cats.includes("band") ? ["band" as const] : []),
      ...(BAR_EXERCISES.has(e.id) ? ["pull-up bar" as const] : []),
    ],
    ...(BAR_TAGS[e.id] ? { barTags: BAR_TAGS[e.id] } : {}),
    loadType: loadType(e, cats),
    ...(loadType(e, cats) === "bodyweight" ? shareOf(e) : {}),
    // Sides taken in turn within a set are one set of both, not a set of each.
    unilateral:
      /single(?!-cone)|one[- ]arm|one[- ]leg|lunge|split squat|step[- ]up|unilateral|bulgarian|pistol/i.test(e.name) ||
      (/kickback/i.test(e.name) && !/tricep/i.test(e.name)),
    ...(ALTERNATING.has(e.id) ? { alternating: true } : {}),
    cues: cuesFor(e, mp),
  };
}
writeFileSync(new URL("../assets/exercise-enrichment.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(`wrote ${Object.keys(out).length} enrichments`);
