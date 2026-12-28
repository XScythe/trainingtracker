import { formatDuration, type CardioLogInput } from "./cardio-log";
import { durationText } from "./duration";
import type { LoadType } from "./exercise-enrichment";
import type { TrainingExperience } from "./goal-profile-targets";
import { SESSION_EFFORTS, type SessionEffort } from "./plan-advice";
import type { GoalProfile } from "./program";
import { roughSeconds } from "./session-length";
import type { SetLogInput } from "./set-log";
import type { SetPrescription } from "./set-prescription";
import { slotBlocks } from "./superset";
import { clockText, WEEKDAYS, type TrainingDays } from "./training-days";
import { dateText, type WeighInInput } from "./trend-weight";
import { formatDistance, formatDistanceAmount, formatWeight, distanceUnitFor, type WeightUnit } from "./units";

/** An Exercise Slot as the text reads it; a data-layer one with its Exercise's muscles fits. */
type WrittenSlot = SetPrescription & {
  id: string;
  exerciseId: string;
  exerciseName: string | null;
  supersetId: string | null;
  primaryMuscles: readonly string[];
  /** Whether its reps are of each side. */
  unilateral: boolean;
};

/** A finished Session as the text reads it; a data-layer Session fits. */
export interface WrittenSession {
  /** The Workout Template's name when the Session started. */
  title: string;
  /** Epoch milliseconds. */
  startedAt: number;
  endedAt: number | null;
  effort: SessionEffort | null;
  exercises: readonly {
    exerciseId: string;
    exerciseName: string | null;
    loadType: LoadType;
    status: string;
    setLogs: readonly (SetLogInput & { note?: string | null })[];
  }[];
  cardioLogs: readonly (CardioLogInput & { exerciseId: string; exerciseName: string | null })[];
}

export interface ProgramToWrite {
  name: string;
  goalProfile: GoalProfile;
  /** Null while the user has chosen none. */
  trainingExperience: TrainingExperience | null;
  trainingDays: TrainingDays | null;
  /** What there is to train with; null without a Gym Profile. */
  equipment: readonly string[] | null;
  unit: WeightUnit;
  workoutTemplates: readonly { name: string; seconds: number; slots: readonly WrittenSlot[] }[];
  /** Hard Sets a muscle gets with each Workout Template done once, and the range the Goal Profile asks for. */
  hardSets: { range: { min: number; max: number }; muscles: readonly { muscle: string; sets: number }[] } | null;
  /** Its finished Sessions; null to leave them out. */
  sessions: readonly WrittenSession[] | null;
  /** Null to leave them out. */
  weighIns: readonly WeighInInput[] | null;
}

/** A name or a note on one line, with nothing in it that Markdown would read as a table's edge. */
const plain = (text: string) => text.replace(/\s+/g, " ").trim().replaceAll("|", "\\|");
const row = (cells: readonly (string | number)[]) => `| ${cells.join(" | ")} |`;
const table = (head: readonly string[], rows: readonly (readonly (string | number)[])[]) => [
  row(head),
  row(head.map(() => "---")),
  ...rows.map(row),
];
const nameOf = (one: { exerciseId: string; exerciseName: string | null }) => plain(one.exerciseName ?? one.exerciseId);

function targetText(slot: SetPrescription, unit: WeightUnit): string {
  const range = (min: string, max: string) => (min === max ? min : `${min}–${max}`);
  switch (slot.measure) {
    case "km":
      return `${range(formatDistanceAmount(slot.min, unit), formatDistanceAmount(slot.max, unit))} ${distanceUnitFor(unit)}`;
    case "seconds":
      return `${range(String(slot.min), String(slot.max))} s`;
    case "reps":
      return `${range(String(slot.min), String(slot.max))} reps`;
  }
}

/** The numbers of the slots, those of a Superset sharing one: 1, 2a, 2b, 3. */
const numbered = (slots: readonly WrittenSlot[]) =>
  slotBlocks(slots).flatMap((block, i) =>
    block.kind === "slot"
      ? [{ number: `${i + 1}`, slot: block.slot }]
      : block.slots.map((slot, j) => ({ number: `${i + 1}${String.fromCharCode(97 + j)}`, slot })),
  );

function loadText(loadType: LoadType, log: SetLogInput, unit: WeightUnit): string {
  if (log.loadKg === null) return loadType === "bodyweight" || loadType === "assisted" ? "body weight" : "";
  const weight = formatWeight(log.loadKg, unit);
  if (loadType === "bodyweight") return log.loadKg === 0 ? "body weight" : `body weight + ${weight}`;
  return loadType === "assisted" ? `body weight - ${weight}` : weight;
}

function setText(loadType: LoadType, log: SetLogInput & { note?: string | null }, unit: WeightUnit): string {
  const amount = log.measure === "km" ? formatDistance(log.amount, unit) : log.measure === "seconds" ? `${log.amount} s` : `${log.amount}`;
  const load = loadText(loadType, log, unit);
  const facts = [
    ...(log.setType === "working" ? [] : [log.setType]),
    ...(log.side === null ? [] : [log.side]),
    ...(log.rir === null ? [] : [`RIR ${log.rir}`]),
    ...(log.note ? [`"${plain(log.note)}"`] : []),
  ];
  const done = load ? `${load} × ${amount}` : log.measure === "reps" ? `${amount} reps` : amount;
  return facts.length > 0 ? `${done} (${facts.join(", ")})` : done;
}

function sessionLines(session: WrittenSession, unit: WeightUnit): string[] {
  const took =
    session.endedAt === null ? [] : [durationText(Math.max(60, Math.round((session.endedAt - session.startedAt) / 60_000) * 60))];
  const effort = SESSION_EFFORTS.find((one) => one.effort === session.effort);
  const facts = [...took, ...(effort ? [`felt ${effort.label.toLowerCase()}`] : [])];
  return [
    `### ${dateText(session.startedAt)}: ${plain(session.title)}${facts.length > 0 ? ` (${facts.join(", ")})` : ""}`,
    "",
    ...session.exercises.flatMap((performed) => {
      const sets = performed.setLogs.map((log) => setText(performed.loadType, log, unit)).join("; ");
      return sets || performed.status === "skipped" ? [`- ${nameOf(performed)}: ${sets || "skipped"}`] : [];
    }),
    ...session.cardioLogs.map((log) => {
      const distance = log.distanceKm === null ? [] : [formatDistance(log.distanceKm, unit)];
      return `- ${nameOf(log)}: ${[formatDuration(log.durationSeconds), ...distance, log.intensity].join(", ")}`;
    }),
  ];
}

/**
 * A Program as Markdown to hand to a language model, or to anyone, for advice: what it is for, how to read it, each Workout Template
 * as a table and, where given, what was performed and the Weigh-ins, both oldest first.
 */
export function programMarkdown(program: ProgramToWrite, now: number): string {
  const { unit, trainingDays, equipment, hardSets, sessions, weighIns } = program;
  const inOrder = [...(sessions ?? [])].sort((a, b) => a.startedAt - b.startedAt);
  const sections: string[][] = [
    [
      `# Program: ${plain(program.name)}`,
      "",
      `This is the strength training Program I follow, written out on ${dateText(now)}. Review it for my goal and suggest concrete changes: which Exercises, sets, reps or rests to change, and why.`,
    ],
    [
      "## About me",
      "",
      `- Goal: ${program.goalProfile}`,
      ...(program.trainingExperience ? [`- Training experience: ${program.trainingExperience}`] : []),
      ...(trainingDays && trainingDays.weekdays.length > 0
        ? [`- Training days: ${trainingDays.weekdays.map((day) => WEEKDAYS[day]).join(", ")} at ${clockText(trainingDays.time)}`]
        : ["- Training days: not fixed; the Workout Templates are done in turn"]),
      ...(equipment ? [`- Equipment I can use: ${equipment.length > 0 ? equipment.map(plain).join(", ") : "none"}`] : []),
    ],
    [
      "## How to read this",
      "",
      "- A Workout Template is one training occasion. They are done in this order, then from the first again.",
      "- RIR is reps in reserve: how many more reps I could have done.",
      "- Exercises with the same number (2a, 2b) are a superset: done back to back, with the rest after the last.",
      ...(sessions
        ? [
            `- Performed sets are written load × reps, in ${unit}. They are working sets unless marked otherwise.`,
            '- "body weight + 10" is added load; "body weight - 10" is assistance from a machine or band.',
          ]
        : []),
    ],
    ["## Workout Templates", ...(program.workoutTemplates.length === 0 ? ["", "None yet."] : [])],
    ...program.workoutTemplates.map(({ name, seconds, slots }, i) => [
      `### ${i + 1}. ${plain(name)}${slots.length > 0 ? ` (about ${durationText(roughSeconds(seconds))})` : ""}`,
      "",
      ...(slots.length === 0
        ? ["No Exercises yet."]
        : table(
            ["#", "Exercise", "Primary muscles", "Sets", "Per set", "Target RIR", "Target load", "Rest"],
            numbered(slots).map(({ number, slot }) => [
              number,
              nameOf(slot),
              slot.primaryMuscles.map(plain).join(", ") || "-",
              slot.sets,
              `${targetText(slot, unit)}${slot.unilateral ? " a side" : ""}`,
              slot.rir ?? "-",
              slot.loadKg === null ? "-" : `${formatWeight(slot.loadKg, unit)} ${unit}`,
              durationText(slot.restSeconds),
            ]),
          )),
    ]),
    ...(hardSets && hardSets.muscles.some(({ sets }) => sets > 0)
      ? [
          [
            "## Sets per muscle",
            "",
            `With each Workout Template done once a week. The app aims for ${hardSets.range.min}–${hardSets.range.max} sets a muscle for my goal.`,
            "",
            ...table(
              ["Muscle", "Sets"],
              hardSets.muscles.map(({ muscle, sets }) => [plain(muscle), sets]),
            ),
          ],
        ]
      : []),
    ...(sessions
      ? [["## What I did", ...(inOrder.length === 0 ? ["", "Nothing yet."] : [])], ...inOrder.map((one) => sessionLines(one, unit))]
      : []),
    ...(weighIns
      ? [
          [
            "## My body weight",
            "",
            ...(weighIns.length === 0
              ? ["Nothing recorded yet."]
              : table(
                  ["Date", "Body weight"],
                  [...weighIns]
                    .sort((a, b) => a.recordedAt - b.recordedAt)
                    .map(({ recordedAt, weightKg }) => [dateText(recordedAt), `${formatWeight(weightKg, unit)} ${unit}`]),
                )),
          ],
        ]
      : []),
  ];
  return `${sections.map((lines) => lines.join("\n")).join("\n\n")}\n`;
}
