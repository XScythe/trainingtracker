import type { Citation } from "./goal-profile-targets";
import { isHardSet } from "./progression";
import type { SetLogInput } from "./set-log";
import type { SetPrescription } from "./set-prescription";

/** The Session Effort scale: the numbers and words of Foster's session RPE, those with a word of their own from easy up. */
export const SESSION_EFFORTS = [
  { effort: 2, label: "Easy" },
  { effort: 3, label: "Moderate" },
  { effort: 5, label: "Hard" },
  { effort: 7, label: "Very hard" },
  { effort: 10, label: "Maximal" },
] as const;

export type SessionEffort = (typeof SESSION_EFFORTS)[number]["effort"];

export const isSessionEffort = (value: unknown): value is SessionEffort => SESSION_EFFORTS.some(({ effort }) => effort === value);

/**
 * When the plan follows how Sessions felt. More weekly sets build more muscle, with less from each one added (Pelland 2025,
 * Schoenfeld 2017b), so sets go up only towards the Goal Profile's range and one at a time. Asking how the whole Session was is
 * the session RPE method (Haddad 2017). How many Sessions it takes and which answers count is editorial. The sources are in
 * `docs/research/effort-guidance.md`.
 */
export const PLAN_ADVICE_RULES = {
  /** The Sessions of the Workout Template that must agree, all done with the sets it has now. */
  sessions: 2,
  /** At most this is room for more; at least the other is too much. */
  roomAtMost: 5,
  tooMuchFrom: 7,
  /** The sets one Exercise Slot is kept between. */
  fewestSets: 2,
  mostSets: 5,
  /** Reps lost from the first Hard Set to the last at one load that show an Exercise was too much. */
  repsLost: 3,
  citations: [
    {
      source: "Haddad 2017",
      reference:
        "Haddad M et al. Session-RPE method for training load monitoring: validity, ecological usefulness, and influencing factors. Front Neurosci 11:612.",
    },
    {
      source: "Schoenfeld 2017b",
      reference:
        "Schoenfeld BJ, Ogborn D, Krieger JW. Dose-response relationship between weekly resistance training volume and increases in muscle mass. J Sports Sci 35(11):1073-1082.",
    },
    {
      source: "Pelland 2025",
      reference:
        "Pelland JC et al. The resistance training dose response: meta-regressions exploring the effects of weekly volume and frequency on muscle hypertrophy and strength gain. Sports Med (2025). doi:10.1007/s40279-025-02344-w",
    },
  ] satisfies Citation[],
  note: "rule editorial",
};

/** The facts of a Session the advice reads; a data-layer Session fits. */
export interface AdvisedSession {
  effort: SessionEffort | null;
  exercises: readonly {
    exerciseSlotId: string | null;
    prescription: SetPrescription | null;
    setLogs: readonly Pick<SetLogInput, "setType" | "measure" | "amount" | "loadKg" | "side">[];
  }[];
}

/** An Exercise Slot of the Workout Template as it is now. */
export interface AdvisedSlot {
  id: string;
  exerciseName: string;
  primaryMuscles: readonly string[];
  sets: number;
  supersetId: string | null;
}

/** A change of one Exercise Slot's sets, for the user to accept. */
export interface SetsChange {
  kind: "add-set" | "remove-set";
  slotId: string;
  exerciseName: string;
  from: number;
  to: number;
  /** The muscle the change is for, and its planned Hard Sets a week before it. */
  muscle: string;
  weeklySets: number;
}

export type PlanAdvice =
  /** Too few Sessions with an answer on the plan as it is; how many more it takes. */
  | { kind: "wait"; sessions: number }
  | SetsChange
  /** Too much, with no set to spare. */
  | { kind: "lighter" }
  | { kind: "keep" };

type AdvisedExercise = AdvisedSession["exercises"][number];

/** Whether an Exercise was too much: a set short of its range, or reps falling away over its sets at one load. */
function struggled({ prescription, setLogs }: AdvisedExercise): boolean {
  const hard = setLogs.filter((s) => isHardSet(s) && s.setType !== "drop");
  if (prescription && hard.some((s) => s.measure === prescription.measure && s.amount < prescription.min)) return true;
  return hard.some((first, at) => {
    const last = hard.findLast((s) => s.side === first.side && s.loadKg === first.loadKg);
    return (
      first.measure === "reps" && last !== undefined && hard.indexOf(last) > at && first.amount - last.amount >= PLAN_ADVICE_RULES.repsLost
    );
  });
}

/**
 * What the answers to how the Sessions felt say about the plan: a set more for a muscle under its range when they leave room, a set
 * less for one with sets to spare when they were too much, one change at a time. `sessions` are the Workout Template's finished
 * Sessions, newest first. A change starts the count again, since Sessions done with other sets say nothing about it.
 */
export function planAdvice({
  sessions,
  slots,
  weeklySets,
  range,
}: {
  sessions: readonly AdvisedSession[];
  slots: readonly AdvisedSlot[];
  /** The Program's planned Hard Sets a week for each muscle. */
  weeklySets: ReadonlyMap<string, number>;
  range: { min: number; max: number };
}): PlanAdvice {
  const rules = PLAN_ADVICE_RULES;
  const onPlan = ({ exercises }: AdvisedSession) =>
    exercises.every((e) => {
      const slot = slots.find((s) => s.id === e.exerciseSlotId);
      return !slot || !e.prescription || e.prescription.sets === slot.sets;
    });
  const last = sessions.slice(0, rules.sessions);
  const unanswered = last.findIndex((s) => s.effort === null || !onPlan(s));
  const answered = unanswered < 0 ? last.length : unanswered;
  if (answered < rules.sessions) return { kind: "wait", sessions: rules.sessions - answered };

  const efforts = last.map((s) => s.effort ?? 0);
  const hadTrouble = (slot: AdvisedSlot) => last[0]!.exercises.some((e) => e.exerciseSlotId === slot.id && struggled(e));
  const trained = (slot: AdvisedSlot) =>
    last[0]!.exercises.some((e) => e.exerciseSlotId === slot.id && e.setLogs.some((s) => isHardSet(s)));
  // Superset members are done in turns, so their sets go together and none is changed on its own.
  const single = slots.filter((slot) => slot.supersetId === null && slot.primaryMuscles.length > 0);
  const setsOf = (muscle: string) => weeklySets.get(muscle) ?? 0;
  const change = (slot: AdvisedSlot, by: 1 | -1, muscle: string): SetsChange => ({
    kind: by > 0 ? "add-set" : "remove-set",
    slotId: slot.id,
    exerciseName: slot.exerciseName,
    from: slot.sets,
    to: slot.sets + by,
    muscle,
    weeklySets: setsOf(muscle),
  });
  const fewestFirst = (slot: AdvisedSlot) => [...slot.primaryMuscles].sort((a, b) => setsOf(a) - setsOf(b))[0]!;

  if (efforts.every((effort) => effort >= rules.tooMuchFrom)) {
    const [slot] = single
      .filter((s) => s.sets > rules.fewestSets && s.primaryMuscles.every((muscle) => setsOf(muscle) - 1 >= range.min))
      .sort((a, b) => Number(hadTrouble(b)) - Number(hadTrouble(a)) || b.sets - a.sets);
    return slot ? change(slot, -1, fewestFirst(slot)) : { kind: "lighter" };
  }
  if (efforts.every((effort) => effort <= rules.roomAtMost)) {
    const [slot] = single
      .filter(
        (s) =>
          s.sets < rules.mostSets &&
          trained(s) &&
          !hadTrouble(s) &&
          setsOf(fewestFirst(s)) < range.min &&
          s.primaryMuscles.every((muscle) => setsOf(muscle) + 1 <= range.max),
      )
      .sort((a, b) => setsOf(fewestFirst(a)) - setsOf(fewestFirst(b)) || a.sets - b.sets);
    if (slot) return change(slot, 1, fewestFirst(slot));
  }
  return { kind: "keep" };
}
