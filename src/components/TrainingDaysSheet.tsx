import { useState } from "react";
import { Linking, View } from "react-native";
import { REMINDERS, WEEKDAYS } from "../domain/training-days";
import { askToNotify } from "../notifications/session-notification";
import { useAppData } from "./AppDataProvider";
import { REMINDER_TEXT } from "./plannedDay";
import { BottomSheet } from "./ui/BottomSheet";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { ListRow } from "./ui/ListRow";
import { TimeField } from "./ui/TimeField";
import { ValueRow } from "./ValueRow";
import { updateReminder } from "./workoutReminder";

const EVENING = 18 * 60;
/** The weekend goes to a line of its own as a whole where seven days do not fit on one. */
const PARTS = [
  [0, 1, 2, 3, 4],
  [5, 6],
];

/** A Program's Training Days: the weekdays, none for an order only, the time of day and when the reminder comes. */
export function TrainingDaysSheet({ programId, onSaved, onClose }: { programId: string; onSaved: () => void; onClose: () => void }) {
  const api = useAppData();
  const [saved, setSaved] = useState(() => ({ days: api.getTrainingDays(programId), reminder: api.getReminder() }));
  const [weekdays, setWeekdays] = useState<readonly number[]>(saved.days?.weekdays ?? []);
  const [time, setTime] = useState(saved.days?.time ?? EVENING);
  const [reminder, setReminder] = useState(saved.reminder);
  const changed =
    weekdays.join() !== (saved.days?.weekdays ?? []).join() || time !== (saved.days?.time ?? EVENING) || reminder !== saved.reminder;
  // A time without a day is no plan, so there is nothing to save of it.
  const canSave = changed && (weekdays.length > 0 || saved.days !== null || reminder !== saved.reminder);
  const toggle = (day: number) =>
    setWeekdays(weekdays.includes(day) ? weekdays.filter((d) => d !== day) : [...weekdays, day].sort((a, b) => a - b));
  const trains = weekdays.length > 0;
  const [refused, setRefused] = useState(false);
  const save = async () => {
    const days = trains ? { weekdays, time } : null;
    api.setTrainingDays(programId, days);
    api.setReminder(reminder);
    updateReminder(api);
    setSaved({ days, reminder });
    // Only here, where it is plain what the leave is for.
    if (trains && reminder !== "off" && !(await askToNotify())) setRefused(true);
    else onSaved();
  };
  return (
    <BottomSheet
      title="Training days"
      unsaved={canSave}
      // Refused, it is saved all the same.
      onClose={refused ? onSaved : onClose}
      footer={
        <>
          {refused && (
            <ListRow
              icon="bell-off-outline"
              title="Notifications are off"
              subtitle="Allow them for the Reminder to come"
              onPress={() => void Linking.openSettings()}
            />
          )}
          {refused && !changed ? (
            <Button variant="primary" size="large" label="Done" name="with training days" onPress={onSaved} />
          ) : (
            <Button variant="primary" size="large" label="Save" name="training days" disabled={!canSave} onPress={() => void save()} />
          )}
        </>
      }
    >
      <View className="flex-row flex-wrap gap-1">
        {PARTS.map((part) => (
          <View key={part[0]} className="flex-row gap-1">
            {part.map((day) => (
              <Chip
                key={day}
                round
                role="checkbox"
                label={WEEKDAYS[day]!.slice(0, 1)}
                accessibilityLabel={WEEKDAYS[day]}
                selected={weekdays.includes(day)}
                onPress={() => toggle(day)}
              />
            ))}
          </View>
        ))}
      </View>
      <View
        pointerEvents={trains ? "auto" : "none"}
        importantForAccessibility={trains ? "auto" : "no-hide-descendants"}
        className={trains ? "" : "opacity-40"}
      >
        <TimeField value={time} onChange={setTime} />
      </View>
      <ValueRow icon="bell-outline" title="Reminder" value={REMINDER_TEXT[reminder]}>
        {(close) =>
          REMINDERS.map((choice) => (
            <ListRow
              key={choice}
              title={REMINDER_TEXT[choice]}
              selected={choice === reminder}
              onPress={() => {
                close();
                setReminder(choice);
              }}
            />
          ))
        }
      </ValueRow>
    </BottomSheet>
  );
}
