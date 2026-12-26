import type { PlannedNextUp } from "../data/api";
import { addDays, nextTrainingDay, pushBackDays, type Day } from "../domain/training-days";
import { dayText, fullDayText } from "./plannedDay";
import { BottomSheet } from "./ui/BottomSheet";
import { ListRow } from "./ui/ListRow";

/** The days the Next Up can be pushed back to, one press each, and back to its usual day once it was; null for that. */
export function MoveSheet({
  plan,
  onMove,
  onTrainingDays,
  onClose,
}: {
  plan: PlannedNextUp;
  onMove: (to: Day | null) => void;
  /** To the days themselves, for a change that is to last. */
  onTrainingDays: () => void;
  onClose: () => void;
}) {
  const { workoutTemplate, trainingDays, today, day, usualDay } = plan;
  const nextDay = nextTrainingDay(trainingDays.weekdays, addDays(day, 1));
  return (
    <BottomSheet title={`Move ${workoutTemplate.name}`} onClose={onClose}>
      {pushBackDays(trainingDays.weekdays, day).map((to) => (
        <ListRow
          key={to}
          icon="calendar-arrow-right"
          title={to === addDays(today, 1) ? dayText(to, today) : fullDayText(to)}
          {...(to === nextDay && { subtitle: "Next training day" })}
          chevron={false}
          onPress={() => onMove(to)}
        />
      ))}
      {day !== usualDay && (
        <ListRow icon="undo" title="Back to the plan" subtitle={fullDayText(usualDay)} chevron={false} onPress={() => onMove(null)} />
      )}
      <ListRow icon="calendar-week" title="Training days" onPress={onTrainingDays} />
    </BottomSheet>
  );
}
