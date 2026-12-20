import { Text, View } from "react-native";
import type { AppDataApi, Program } from "../data/api";
import { programChecks } from "../domain/best-practice-checks";
import { activeTargets } from "../domain/goal-profile-targets";
import { checkedExercises, ChooseInSettings, Insights } from "./Insights";
import { TargetSources } from "./TargetSources";
import { SectionHeader } from "./ui/SectionHeader";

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
    return <ChooseInSettings shape="card" missing="Choose your Training Experience in Settings to see Insights." />;
  }
  const { targets, hardSets, insights } = checks;
  return (
    <>
      {hardSets.length > 0 && (
        <View className="gap-1">
          <SectionHeader title="Hard Sets per week" />
          <Text className="font-body text-caption text-text-muted">With each Workout Template done once a week.</Text>
          {hardSets.map(({ muscle, text, insight }) => (
            <Text key={muscle} testID="projected-hard-sets" className={`font-body text-body ${insight ? "text-text" : "text-text-muted"}`}>
              {text}
            </Text>
          ))}
          <TargetSources {...targets.hardSetsPerMusclePerWeek} />
        </View>
      )}
      {insights.length > 0 && <Insights title="Insights" insights={insights} empty="" />}
    </>
  );
}
