import type { GoalProfile } from "./program";

/**
 * Goal Profile targets the Program Builder reads, as data. Copied from the approved tables in
 * `docs/research/goal-profile-targets.md` (approved 2026-12-05, issue #10); the source keys resolve
 * against that document's Sources list. Only the targets a Set Prescription needs are here so far.
 */

export type TrainingExperience = "beginner" | "intermediate" | "advanced";

type Range = readonly [min: number, max: number];

interface Target {
  /** One range per Training Experience. */
  range: Record<TrainingExperience, Range>;
  sources: readonly string[];
}

interface GoalProfileTargets {
  /** Target rep range for working sets. */
  reps: Target;
  /** Rest between sets of the same Exercise, minutes. */
  restMinutes: Target;
}

const perExperience = (beginner: Range, intermediate: Range, advanced: Range) => ({ beginner, intermediate, advanced });

export const GOAL_PROFILE_TARGETS: Record<GoalProfile, GoalProfileTargets> = {
  Strength: {
    reps: { range: perExperience([6, 10], [3, 8], [1, 6]), sources: ["ACSM 2009", "Schoenfeld 2017a"] },
    restMinutes: { range: perExperience([2, 3], [3, 5], [3, 5]), sources: ["Schoenfeld 2016", "ACSM 2009"] },
  },
  Hypertrophy: {
    reps: { range: perExperience([6, 15], [6, 15], [5, 20]), sources: ["Schoenfeld 2017a", "Lopez 2021", "ACSM 2009"] },
    restMinutes: { range: perExperience([1.5, 3], [2, 3], [2, 3]), sources: ["Schoenfeld 2016", "ACSM 2009"] },
  },
  "Muscular Endurance": {
    reps: { range: perExperience([12, 20], [15, 25], [15, 30]), sources: ["ACSM 2009", "Schoenfeld 2017a"] },
    restMinutes: { range: perExperience([0.5, 2], [0.5, 2], [0.5, 2]), sources: ["ACSM 2009"] },
  },
  "Fat Loss": {
    reps: { range: perExperience([6, 15], [6, 15], [6, 15]), sources: ["ACSM 2009", "Murphy 2022"] },
    restMinutes: { range: perExperience([1.5, 3], [2, 3], [2, 3]), sources: ["Schoenfeld 2016"] },
  },
  "General Fitness": {
    reps: { range: perExperience([8, 15], [8, 15], [6, 15]), sources: ["Garber 2011", "ACSM 2009"] },
    restMinutes: { range: perExperience([1, 2], [1.5, 3], [1.5, 3]), sources: ["ACSM 2009"] },
  },
};
