import type { MovementPattern } from "../src/domain/exercise-enrichment";

/**
 * Two things to mind while doing an Exercise, short enough to read between sets. A Movement Pattern is too wide to give them: it
 * told someone doing crunches to lead with the elbows. The first kind whose name fits gives them, and the pattern only where none does.
 *
 * Sources: the squat, hinge, press, pull and plyometric cues paraphrase the exercise technique and plyometric chapters of Haff & Triplett
 * (eds.), Essentials of Strength Training and Conditioning, 4th ed. (NSCA, 2016); the others restate the bundled instructions.
 */
interface Kind {
  name: RegExp;
  /** The first primary muscle, where the name alone does not tell. */
  muscle?: RegExp;
  /** The Movement Patterns it can be of. */
  pattern?: RegExp;
  cues: [string, string];
}

const RAISE: [string, string] = ["Lead with the elbows, not the hands", "Stop at shoulder height, lower slowly"];

const KINDS: Kind[] = [
  { name: /-smr|foam roll/, cues: ["Roll slowly along the muscle", "Pause where it is tender, and breathe"] },
  { name: /.*/, pattern: /mobility/, cues: ["Ease into the stretch, no bouncing", "Breathe and relax into the position"] },
  { name: /rope jumping/, cues: ["Turn the rope from the wrists", "Small jumps, at a pace you can keep"] },
  { name: /.*/, pattern: /cardio/, cues: ["Hold a steady, sustainable pace", "Breathe rhythmically"] },
  // On the bar.
  {
    name: /hanging (leg|pike)|wind sprints|gorilla|knee\/hip raise/,
    cues: ["Curl the hips up, don't swing the legs", "Lower slowly, without swinging"],
  },
  { name: /scapular pull-up/, cues: ["Hang from the pull-up bar with straight arms", "Move only the shoulder blades, down and back up"] },
  { name: /muscle[- ]up/, cues: ["Pull explosively, chest to the bar", "Lean over the bar, then press up"] },
  { name: /rope climb|london bridges/, cues: ["Pull the elbows down to your sides", "Lower yourself hand under hand, no sliding"] },
  {
    name: /pull[- ]?ups?\b|chins?\b|chin-up/,
    pattern: /vertical pull/,
    cues: ["Hang from the pull-up bar with arms fully extended", "Shoulder blades down first, then elbows to the hips"],
  },
  {
    name: /straight-arm pulldown|pullover|cable incline pushdown/,
    cues: ["Keep the arms nearly straight", "Move from the shoulders, ribs down"],
  },
  // The Olympic lifts and what is trained for them.
  { name: /snatch balance|jerk balance|heaving/, cues: ["Drop under the bar fast", "Catch it with locked arms and a tight trunk"] },
  {
    name: /split jerk|power jerk|squat jerk|kettlebell jerk/,
    cues: ["Dip straight down, then drive with the legs", "Catch it with locked arms, then stand"],
  },
  { name: /push press/, cues: ["Dip straight down, then drive with the legs", "Finish with the arms locked overhead"] },
  { name: /rack delivery/, cues: ["Whip the elbows forward and up", "Let the bar land on the shoulders, not the hands"] },
  {
    name: /kettlebell.*(clean|snatch)/,
    cues: ["Snap the hips, the arm only guides", "Keep the bell close, let it turn around the wrist gently"],
  },
  {
    name: /snatch pull|clean pull|snatch deadlift|clean deadlift/,
    cues: ["Keep the bar close and the back flat", "Push the floor away, shoulders over the bar"],
  },
  {
    name: /clean|snatch(?! shrug)/,
    pattern: /hinge/,
    cues: ["Keep the bar close and the back flat", "Extend the hips hard before the arms pull"],
  },
  // Moving fast.
  { name: /push[- ]?up.*jump|plyo.*push|drop push/, cues: ["Body in one straight line", "Push off fast, land with soft elbows"] },
  {
    name: /seated box jump|freehand|star jump|knee tuck jump/,
    cues: ["Load the hips and knees, then drive up through the legs", "Land softly, knees over the toes"],
  },
  { name: /weighted jump|kneeling jump/, cues: ["Hold the weight tight, drive up through the legs", "Land softly, knees over the toes"] },
  {
    name: /jump|\bhops?\b|bound|\bleap\b|butt kick|box skip|bench sprint|box shuffle|push-off|hop-sprint/,
    cues: ["Load the hips and knees before takeoff, arms swing to assist", "Land softly, knees over the toes"],
  },
  { name: /sled (push|drag)|bear crawl sled/, cues: ["Lean into it with a straight back", "Drive the ground away in short, strong steps"] },
  { name: /backward (drag|walk)/, cues: ["Lean back with a straight back", "Short, quick steps, pushing through the legs"] },
  {
    name: /sprint|start technique|wall drill|moving claw|skipping|quick step|arm drill|lunge sprint/,
    cues: ["Stay tall and relaxed", "Quick feet, arms and knees driving forward"],
  },
  {
    name: /slam|throw|chest pass|chest push|scoop|heavy bag|push from stance/,
    cues: ["Start from the legs and hips", "Throw as hard as you can, reset each time"],
  },
  { name: /battling ropes/, cues: ["Knees soft, trunk still", "Whip the ropes from the shoulders, keep the rhythm"] },
  { name: /sledgehammer/, cues: ["Turn through the hips", "Let the top hand slide down as you swing"] },
  // Things lifted and carried.
  {
    name: /atlas|keg|sandbag|tire flip|power stairs|car deadlift|log lift|conan/,
    cues: ["Hold it close, with a flat back", "Lift with the legs and hips, not the arms"],
  },
  { name: /circus bell/, cues: ["Drive it up with the legs", "Lock the arm, ribs down"] },
  { name: /crucifix/, cues: ["Arms straight out at shoulder height", "Stand tall, keep breathing"] },
  { name: /monster walk/, cues: ["Keep the bands tight all the way", "Knees apart, small steps"] },
  // The trunk.
  { name: /plank|side bridge/, cues: ["One straight line from head to heels", "Brace the belly and keep breathing"] },
  { name: /rollout|ab roller|fallout/, cues: ["Tighten the belly before you roll out", "Only as far as your lower back stays flat"] },
  { name: /dead bug/, cues: ["Press your lower back into the floor", "Move the opposite arm and leg slowly"] },
  { name: /pallof/, cues: ["Press straight out, don't let the cable turn you", "Hips and shoulders face forward"] },
  { name: /heel touchers/, cues: ["Shoulders just off the floor, chin off the chest", "Bend from side to side, reaching for each heel"] },
  { name: /side bend/, cues: ["Bend straight to the side, not forward", "Move slowly, hips still"] },
  {
    name: /air bike|elbow to knee|cross-body crunch|oblique/,
    cues: ["Turn the shoulder toward the knee, not just the elbow", "Don't pull on your neck"],
  },
  { name: /windmill|bent press/, cues: ["Eyes on the bell, arm locked", "Push the hip out and bend sideways with a flat back"] },
  { name: /turkish get-up/, cues: ["Eyes on the bell, arm locked", "One slow step at a time"] },
  {
    name: /mountain climbers|spider crawl/,
    cues: ["Hips level, shoulders over the hands", "Bring the knee forward, keep the belly tight"],
  },
  {
    name: /pull-in|pike|jackknife|leg tucks|cocoons|tuck crunch|ball pull/,
    cues: ["Bring the knees and chest together with the belly", "Straighten out slowly, without touching down"],
  },
  { name: /butt-ups/, cues: ["Lift the hips with the belly, not the legs", "Lower until the body is straight"] },
  {
    name: /reverse crunch|hip raise|leg raise|bottoms up/,
    muscle: /abdominals/,
    cues: ["Curl the hips up off the floor", "Lower slowly, lower back kept down"],
  },
  { name: /flutter kicks/, cues: ["Lift from the glutes, legs nearly straight", "Small, quick kicks"] },
  {
    name: /russian|twist|180|judo|wood chop|spell caster|cable lift/,
    muscle: /abdominals/,
    cues: ["Turn the ribs and shoulders, not just the arms", "Go slowly, hips steady"],
  },
  { name: /figure 8|between the legs/, cues: ["Flat back, hips pushed back", "Pass the bell smoothly from hand to hand"] },
  { name: /press sit-up/, cues: ["Keep the bar over the shoulders", "Lower slowly"] },
  {
    name: /.*/,
    muscle: /abdominals/,
    pattern: /isolation/,
    cues: ["Curl the ribs toward the hips", "Lower slowly, don't pull on your neck"],
  },
  // Neck, forearms and calves.
  { name: /neck (resistance|exercise)/, cues: ["Start light, move slowly", "Never jerk the head"] },
  { name: /wrist|pronation|supination/, muscle: /forearms/, cues: ["Keep the forearm still, only the wrist moves", "Slowly both ways"] },
  { name: /finger|pinch|hand squeeze/, cues: ["Squeeze as hard as you can", "Shoulders down, arms relaxed"] },
  { name: /balance board/, cues: ["Knees soft, eyes on one point", "Correct from the ankles"] },
  { name: /reverse calf/, cues: ["Pull the toes up as high as you can", "Lower slowly"] },
  { name: /calf|calves/, muscle: /calves/, cues: ["Rise as high as you can and pause", "Lower until the calf stretches"] },
  // The shoulders.
  {
    name: /^(?!.*fly).*(internal|external) rotation/,
    cues: ["Elbow at your side, bent at a right angle", "Light weight, slowly both ways"],
  },
  { name: /shrug/, cues: ["Lift the shoulders straight up, no rolling", "Pause at the top, lower slowly"] },
  {
    name: /upright.*row|high pull\b/,
    cues: ["Lead with the elbows, weight close to the body", "Stop when the elbows reach shoulder height"],
  },
  { name: /face pull|low pulley row to neck/, cues: ["Pull to the face, elbows high", "Squeeze the shoulder blades together"] },
  { name: /car drivers/, cues: ["Arms straight out at shoulder height", "Turn the plate slowly from side to side"] },
  { name: /halo/, cues: ["Circle it close around the head", "Ribs down, no leaning"] },
  { name: /pirate ships/, cues: ["Swing from the hips, trunk tall", "Let the bell rise, don't pull it up"] },
  { name: /cuban/, cues: ["Elbows at shoulder height, then turn the arms up", "Light weight, slowly"] },
  { name: /rear[- ]delt rows?/, cues: ["Elbows wide, level with the shoulders", "Squeeze the shoulder blades, no swinging"] },
  {
    name: /rear.*(delt|lateral)|reverse (machine )?fl|back fl|pull apart|sled reverse/,
    muscle: /shoulders/,
    cues: ["Arms nearly straight, open them wide", "Squeeze the shoulder blades, no swinging"],
  },
  { name: /incline shoulder raise/, cues: ["Arms stay straight, only the shoulders move", "Push up, pause, lower slowly"] },
  { name: /raise.*(over|above) head/, cues: ["Arms nearly straight all the way up", "Ribs down, lower slowly"] },
  { name: /raise|lateral|scaption|iron cross|partials/, muscle: /shoulders/, cues: RAISE },
  // The arms.
  { name: /kickback/, muscle: /triceps/, cues: ["Upper arm still, level with the back", "Straighten the arm fully, no swinging"] },
  { name: /pushdown/, cues: ["Elbows pinned to your sides", "Straighten the arms fully, return slowly"] },
  { name: /body-up|body tricep press/, cues: ["Body in one straight line", "Straighten the elbows, forearms do not flare"] },
  {
    name: /extension|skull ?crusher|triceps press|tate press|overhead triceps|jm press/,
    muscle: /triceps/,
    cues: ["Keep the upper arms still", "Straighten the elbows fully, lower slowly"],
  },
  { name: /curl/, muscle: /biceps/, cues: ["Keep the elbows in one place", "Lower all the way, slowly"] },
  // The legs and hips.
  {
    name: /curl|glute[- ]ham|hamstring (slides)|manual hamstring/,
    muscle: /hamstrings/,
    cues: ["Keep the hips still", "Pull the heels in, return slowly"],
  },
  { name: /leg extension/, cues: ["Straighten the knees without a jerk", "Pause at the top, lower slowly"] },
  {
    name: /ab?ductor|ab?duction|adductor|adduction|adductions/,
    cues: ["Move from the hips, trunk still", "Return slowly, don't let it snap back"],
  },
  { name: /hip flexion/, cues: ["Lift the knee, trunk tall", "Lower slowly against the band"] },
  {
    name: /kickback|leg lift|hip extension/,
    muscle: /glutes/,
    cues: ["Push back from the hip, lower back still", "Squeeze the glute at the end"],
  },
  { name: /bridge|hip thrust|hip lift|butt lift/, cues: ["Push through the heels, ribs down", "Squeeze the glutes at the top"] },
  { name: /reverse hyperextension/, cues: ["Lift the legs with the glutes", "Lower them under control, no swinging"] },
  { name: /hyperextension/, cues: ["Bend at the hips with a flat back", "Stop when the body is straight"] },
  { name: /downward facing/, cues: ["Hands under the shoulders", "Lift the legs from the glutes"] },
  { name: /swing/, cues: ["Snap the hips forward, the arms only guide", "Flat back, bell close to the thighs on the way down"] },
  { name: /pull through/, cues: ["Push the hips back with a flat back", "Squeeze the glutes to finish"] },
  {
    name: /leg press|lying machine squat|machine leg press/,
    muscle: /quadriceps/,
    cues: ["Lower back stays on the pad", "Push through the whole foot, knees over the toes"],
  },
  // Pushing.
  {
    name: /leg-over floor press|floor press/,
    cues: ["Lower until the upper arm touches the floor", "Pause there, then press straight up"],
  },
  {
    name: /\bdips?\b/,
    pattern: /horizontal push/,
    cues: ["Shoulders down, away from the ears", "Lower until the upper arms are level, no deeper"],
  },
  { name: /isometric chest|svend/, cues: ["Press the hands together the whole time", "Shoulders down, keep breathing"] },
  { name: /isometric wipers/, cues: ["Body in one straight line", "Shift slowly from one hand to the other"] },
  { name: /handstand/, cues: ["Hands just wider than the shoulders", "Body tight, lower slowly"] },
  { name: /push-?ups?/, muscle: /triceps/, cues: ["Body in one straight line", "Elbows close to your sides"] },
  { name: /push-?ups?/, cues: ["Body in one straight line", "Elbows about halfway out, chest to the floor"] },
  {
    name: /fly|flye|crossover|cross over|butterfly|iron cross|around the worlds/,
    cues: ["Keep a slight bend in the elbows", "Open until the chest stretches, then hug the arms in"],
  },
  { name: /anti-gravity/, cues: ["Chest on the bench", "Press straight ahead in line with the body"] },
  // Pulling.
  { name: /inverted|suspended row|mid row/, cues: ["Body in one straight line", "Pull the chest to the hands"] },
];

const BY_PATTERN: Record<MovementPattern, [string, string]> = {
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

export function cuesFor(exercise: { name: string; primaryMuscles: string[] }, pattern: MovementPattern): [string, string] {
  const name = exercise.name.toLowerCase();
  const fits = (kind: Kind) =>
    kind.name.test(name) && (kind.muscle?.test(exercise.primaryMuscles[0] ?? "") ?? true) && (kind.pattern?.test(pattern) ?? true);
  return KINDS.find(fits)?.cues ?? BY_PATTERN[pattern];
}
