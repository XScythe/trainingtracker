import { useState } from "react";
import { View } from "react-native";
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
  const [saved] = useState(() => ({ days: api.getTrainingDays(programId), reminder: api.getReminder() }));
  const [weekdays, setWeekdays] = useState<readonly number[]>(saved.days?.weekdays ?? []);
  const [time, setTime] = useState(saved.days?.time ?? EVENING);
  const [reminder, setReminder] = useState(saved.reminder);
  const changed =
    weekdays.join() !== (saved.days?.weekdays ?? []).join() || time !== (saved.days?.time ?? EVENING) || reminder !== saved.reminder;
  const toggle = (day: number) =>
    setWeekdays(weekdays.includes(day) ? weekdays.filter((d) => d !== day) : [...weekdays, day].sort((a, b) => a - b));
  const save = () => {
    const trains = weekdays.length > 0;
    api.setTrainingDays(programId, trains ? { weekdays, time } : null);
    api.setReminder(reminder);
    updateReminder(api);
    // Only here, where it is plain what the leave is for.
    if (trains && reminder !== "off") void askToNotify();
    onSaved();
  };
  return (
    <BottomSheet title="Training days" unsaved={changed} onClose={onClose}>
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
      <TimeField value={time} onChange={setTime} />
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
      <Button variant="primary" size="large" label="Save" name="training days" disabled={!changed} onPress={save} />
    </BottomSheet>
  );
}
