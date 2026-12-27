import { daysIntoWeek, type FirstWeekday } from "./training-days";
import type { Intensity } from "./cardio-log";
import type { LoadType } from "./exercise-enrichment";
import { isHardSet } from "./progression";
import { movedBodyWeightKg } from "./body-weight-share";
import { volumeKg, type ReportSetLog } from "./session-report";
import type { SetLogInput } from "./set-log";
import { kg, type Kg } from "./units";

/** What a set counts toward the Hard Sets of a muscle its Exercise trains: in full as a primary muscle, half as a secondary one. */
export const MUSCLE_WEIGHTS = { primary: 1, secondary: 0.5 } as const;

/**
 * A unilateral Exercise's set trains one side and is its own Set Log, so it counts half: a set done on both sides
 * counts once toward a muscle, as a set of a two-sided Exercise does.
 */
const ONE_SIDE_WEIGHT = 0.5;

/**
 * What a minute of cardio counts toward a Goal Profile's cardio range, which is in moderate-intensity minutes: vigorous
 * ones count double (`docs/research/goal-profile-targets.md`, Conventions), and easy cardio is below moderate intensity.
 */
const MODERATE_MINUTE_WEIGHTS: Record<Intensity, number> = { easy: 0, moderate: 1, vigorous: 2 };

export interface AnalyticsExercise {
  exerciseId: string;
  /** The Exercise's current name; null if it no longer exists. */
  exerciseName: string | null;
  /** The Load Type it was performed under. */
  loadType: LoadType;
  bodyWeightShare?: number;
  setLogs: readonly (ReportSetLog & Pick<SetLogInput, "side">)[];
}

/** The Session facts the weekly views read; a data-layer Session fits. */
export interface AnalyticsSession {
  /** Epoch milliseconds. */
  startedAt: number;
  exercises: readonly AnalyticsExercise[];
  cardioLogs: readonly { durationSeconds: number; intensity: Intensity }[];
}

export interface TrainedMuscles {
  primaryMuscles: readonly string[];
  secondaryMuscles: readonly string[];
}

interface MuscleHardSets {
  muscle: string;
  /** Weighted Hard Sets, so not always a whole number. */
  sets: number;
  /** The Hard Sets that trained it as a primary muscle, each in full: what a Goal Profile's range per muscle counts. */
  primeMoverSets: number;
}

export interface TrainingWeek {
  /** 00:00 local time on its first day, epoch milliseconds. */
  weekStart: number;
  /** The muscles with Hard Sets that week, most first. */
  hardSets: MuscleHardSets[];
  volumeKg: Kg;
  cardioMinutes: number;
  /** The same minutes as `MODERATE_MINUTE_WEIGHTS` counts them. */
  moderateCardioMinutes: number;
}

/** One Exercise's volume over the weeks, as performed under one Load Type. */
export interface ExerciseVolume {
  exerciseId: string;
  exerciseName: string | null;
  loadType: LoadType;
  /** In the order of the weeks. */
  weeklyKg: Kg[];
  totalKg: Kg;
}

export interface WeeklyAnalytics {
  /** This week first, then each week before it, empty ones included. */
  weeks: TrainingWeek[];
  /** The Exercises with volume in those weeks, most total volume first. */
  exercises: ExerciseVolume[];
}

const WEEKS = 12;

/**
 * 00:00 local time on the first day of the week `weeksBefore` weeks before the one `time` is in; by calendar days, so summer time never
 * shifts it.
 */
export function weekStart(time: number, firstWeekday: FirstWeekday, weeksBefore = 0): number {
  const day = new Date(time);
  const sinceFirst = daysIntoWeek((day.getDay() + 6) % 7, firstWeekday);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - sinceFirst - 7 * weeksBefore).getTime();
}

/** Each muscle the Exercise trains, once, with its weight; a primary muscle is never also counted as secondary. */
function weightsOf({ primaryMuscles, secondaryMuscles }: TrainedMuscles): Map<string, number> {
  return new Map<string, number>([
    ...secondaryMuscles.map((m) => [m, MUSCLE_WEIGHTS.secondary] as const),
    ...primaryMuscles.map((m) => [m, MUSCLE_WEIGHTS.primary] as const),
  ]);
}

/**
 * The last 12 training weeks (from `firstWeekday`, local time) up to the one `now` is in: Hard Sets per muscle, volume
 * and cardio minutes. A Session belongs whole to the week it started in, also when it runs past midnight.
 *
 * `musclesOf` gives an Exercise's muscles as they are now, so correcting them corrects past weeks too; null for an
 * Exercise that no longer exists. Set Logs from before an Exercise's Load Type changed still count as Hard Sets (also
 * the prime-mover ones) and volume as they were logged, but its volume series is kept per Load Type, never one series of two kinds.
 * `bodyWeightOn` gives the body weight on the day of a time, for a volume as the Session Report has it; null while none is known.
 */
export function weeklyAnalytics(
  sessions: readonly AnalyticsSession[],
  musclesOf: (exerciseId: string) => TrainedMuscles | null,
  now: number,
  firstWeekday: FirstWeekday,
  bodyWeightOn: (time: number) => Kg | null = () => null,
): WeeklyAnalytics {
  const starts = Array.from({ length: WEEKS }, (_, i) => weekStart(now, firstWeekday, i));
  const weeks = starts.map((start) => ({
    weekStart: start,
    muscles: new Map<string, Omit<MuscleHardSets, "muscle">>(),
    volumeKg: kg(0),
    cardioSeconds: 0,
    moderateCardioSeconds: 0,
  }));
  const exercises = new Map<string, ExerciseVolume>();

  for (const session of sessions) {
    const index = starts.indexOf(weekStart(session.startedAt, firstWeekday));
    const week = weeks[index];
    if (week === undefined) continue;
    for (const { durationSeconds, intensity } of session.cardioLogs) {
      week.cardioSeconds += durationSeconds;
      week.moderateCardioSeconds += durationSeconds * MODERATE_MINUTE_WEIGHTS[intensity];
    }
    const bodyWeightKg = bodyWeightOn(session.startedAt);
    for (const performed of session.exercises) {
      const { exerciseId, exerciseName, loadType } = performed;
      const hard = performed.setLogs.filter(isHardSet);
      const sets = hard.reduce((total, log) => total + (log.side === null ? 1 : ONE_SIDE_WEIGHT), 0);
      const muscles = musclesOf(exerciseId);
      if (muscles && sets > 0) {
        for (const [muscle, weight] of weightsOf(muscles)) {
          const counted = week.muscles.get(muscle) ?? { sets: 0, primeMoverSets: 0 };
          week.muscles.set(muscle, {
            sets: counted.sets + sets * weight,
            primeMoverSets: counted.primeMoverSets + (weight === MUSCLE_WEIGHTS.primary ? sets : 0),
          });
        }
      }
      const volume = volumeKg(hard, loadType, movedBodyWeightKg(bodyWeightKg, performed));
      if (volume === 0) continue;
      week.volumeKg = kg(week.volumeKg + volume);
      const key = JSON.stringify([exerciseId, loadType]);
      const series = exercises.get(key) ?? { exerciseId, exerciseName, loadType, weeklyKg: starts.map(() => kg(0)), totalKg: kg(0) };
      series.weeklyKg[index] = kg((series.weeklyKg[index] ?? 0) + volume);
      series.totalKg = kg(series.totalKg + volume);
      exercises.set(key, series);
    }
  }

  return {
    weeks: weeks.map((week) => ({
      weekStart: week.weekStart,
      hardSets: [...week.muscles]
        .map(([muscle, counted]) => ({ muscle, ...counted }))
        .sort((a, b) => b.sets - a.sets || a.muscle.localeCompare(b.muscle)),
      volumeKg: week.volumeKg,
      cardioMinutes: week.cardioSeconds / 60,
      moderateCardioMinutes: week.moderateCardioSeconds / 60,
    })),
    exercises: [...exercises.values()].sort((a, b) => b.totalKg - a.totalKg),
  };
}
