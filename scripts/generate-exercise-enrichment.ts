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

function pattern(e: Source): MovementPattern {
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

function loadType(e: Source, cats: EquipmentCategory[]): LoadType {
  const n = e.name.toLowerCase();
  if (e.category === "cardio") return /run|walk|row|cycl|bike|jog|elliptical|stair|treadmill/.test(n) ? "distance" : "time";
  if (e.category === "stretching" || /plank|hold|wall sit|isometric|\bhang\b|static/.test(n)) return "time";
  if (/assisted/.test(n)) return "assisted";
  if (/weighted/.test(n) && !/jump/.test(n)) return "bodyweight";
  if (cats.length === 1 && cats[0] === "bodyweight") return "bodyweight";
  if (cats.length === 1 && cats[0] === "other" && !e.equipment) return "bodyweight";
  return "external";
}

// Cue sources: the Movement Pattern cues paraphrase exercise-technique guidance in Haff & Triplett (eds.),
// Essentials of Strength Training and Conditioning, 4th ed. (NSCA, 2016), squat, hinge, pressing and pulling
// technique sections. The jump cues paraphrase its plyometric technique guidance. Verify page references before merge.
const JUMP_CUES = [
  "Load the hips and knees before takeoff, arms swing to assist",
  "Land softly, knees over the toes, hips absorbing the impact",
];
const ARMS_FREE_JUMP_CUES = [
  "Load the hips and knees before takeoff, drive up through the legs",
  "Land softly, knees over the toes, hips absorbing the impact",
];

const CUES: Record<MovementPattern, string[]> = {
  "horizontal push": ["Shoulder blades down and back", "Press through a full range without flaring the elbows"],
  "horizontal pull": ["Lead with the elbows", "Squeeze the shoulder blades together at the end"],
  "vertical push": ["Brace the core and glutes", "Press straight overhead, ribs down"],
  "vertical pull": ["Start by pulling the shoulder blades down", "Drive the elbows toward the hips"],
  squat: ["Brace and keep the chest up", "Knees track over the toes, drive through mid-foot"],
  hinge: ["Push the hips back with a flat back", "Squeeze the glutes to finish"],
  lunge: ["Keep the torso upright", "Front knee tracks over the toes"],
  carry: ["Stand tall with ribs down", "Short, controlled steps"],
  rotation: ["Rotate from the torso, not the arms", "Control the return"],
  "anti-rotation": ["Brace and resist the twist", "Keep hips and shoulders square"],
  isolation: ["Control the weight on the way down", "Keep the target muscle doing the work"],
  cardio: ["Hold a steady, sustainable pace", "Breathe rhythmically"],
  mobility: ["Ease into the stretch, no bouncing", "Breathe and relax into the position"],
};

const PULL_UP_BAR_CUE = "Hang from the pull-up bar with arms fully extended";
const PULL_UP_BAR = /^(Pullups|Band Assisted Pull-Up)$/;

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
  "Decline_EZ_Bar_Triceps_Extension Preacher_Curl Lying_Close-Grip_Barbell_Triceps_Extension_Behind_The_Head Lying_High_Bench_Barbell_Curl Seated_Close-Grip_Concentration_Barbell_Curl Lying_Close-Grip_Barbell_Triceps_Press_To_Chin Lying_Triceps_Press Spider_Curl".split(
    " ",
  ),
);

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
    unilateral:
      /single|one[- ]arm|one[- ]leg|alternat|lunge|split squat|step[- ]up|unilateral|bulgarian|pistol/i.test(e.name) ||
      (/kickback/i.test(e.name) && !/tricep/i.test(e.name)),
    cues: PULL_UP_BAR.test(e.name)
      ? [PULL_UP_BAR_CUE, ...CUES[mp]]
      : /jump/i.test(e.name) && !/push[- ]?up/i.test(e.name)
        ? /seated|rope|freehand/i.test(e.name)
          ? ARMS_FREE_JUMP_CUES
          : JUMP_CUES
        : CUES[mp],
  };
}
writeFileSync(new URL("../assets/exercise-enrichment.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(`wrote ${Object.keys(out).length} enrichments`);
