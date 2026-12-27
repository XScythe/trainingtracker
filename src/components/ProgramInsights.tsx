import type { AppDataApi, Program } from "../data/api";
import { programChecks } from "../domain/best-practice-checks";
import { activeTargets } from "../domain/goal-profile-targets";
import { checkedExercises, ChooseInSettings, Insights } from "./Insights";
import { sentence } from "./sessionFormat";
import { Folded } from "./Folded";
import { TargetRange } from "./TargetRange";
import { BarRow } from "./ui/BarRow";
import { Card } from "./ui/Card";
import { IconHeader } from "./ui/IconHeader";

/**
 * The checks of a Program before it is run, against its own Goal Profile, leaving out the Workout Template `without` (one
 * waiting to be deleted). `targets` is null until a Training Experience is chosen to scale them.
 */
export function readProgramChecks(api: AppDataApi, program: Program, without: string | null = null) {
  const experience = api.getTrainingExperience();
  if (experience === null) return null;
  const targets = activeTargets(program.goalProfile, experience);
  const slots = api
    .listWorkoutTemplates(program.id)
    .filter((t) => t.id !== without)
    .flatMap((t) => api.listExerciseSlots(t.id));
  return { targets, ...programChecks(slots, checkedExercises(api), targets) };
}

/** The Program's projected Hard Sets per muscle against its range, and the Insights on its rep ranges and rests. */
export function ProgramInsights({ checks }: { checks: ReturnType<typeof readProgramChecks> }) {
  if (checks === null) {
    return <ChooseInSettings missing="Choose your Training Experience in Settings to see Insights." />;
  }
  const { targets, hardSets, insights } = checks;
  const range = targets.hardSetsPerMusclePerWeek;
  return (
    <>
      {hardSets.length > 0 && (
        <Card>
          <IconHeader
            icon="dumbbell"
            title="Hard Sets per week"
            action={
              <TargetRange
                text={`${range.min}–${range.max}`}
                spoken={`Each Workout Template once a week. Target ${range.min}–${range.max} a muscle`}
              />
            }
          />
          {/* Every muscle at once is a wall of bars. */}
          <Folded
            what="muscles"
            rows={hardSets.map(({ muscle, sets, text, insight }) => (
              <BarRow
                key={muscle}
                testID="projected-hard-sets"
                label={sentence(muscle)}
                detail={insight ? sentence(insight.action) : undefined}
                text={String(sets)}
                value={sets}
                range={range}
                accessibilityLabel={text}
              />
            ))}
          />
        </Card>
      )}
      {insights.length > 0 && <Insights title="Insights" insights={insights} empty="" />}
    </>
  );
}
