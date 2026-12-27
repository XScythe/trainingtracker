import { Text, View } from "react-native";
import { WEEKDAYS, weekdayOf, type Day } from "../domain/training-days";
import { weekStart } from "../domain/weekly-analytics";
import { colors } from "../theme";
import { Icon } from "./ui/Icon";

/** Monday is 0. */
const weekday = (time: number) => (new Date(time).getDay() + 6) % 7;

/**
 * This week at a glance: a ✓ on each day a finished Session started, a ring on each of its days still `planned`, a dot on the others, and
 * today on a ground of its own.
 */
export function WeekStrip({
  sessions,
  planned,
  now,
}: {
  sessions: readonly { startedAt: number }[];
  planned: readonly Day[];
  now: number;
}) {
  const from = weekStart(now);
  const trained = new Set(sessions.filter(({ startedAt }) => startedAt >= from).map(({ startedAt }) => weekday(startedAt)));
  const today = weekday(now);
  const ahead = new Set(planned.map(weekdayOf));
  const on = WEEKDAYS.filter((_, i) => trained.has(i));
  const still = WEEKDAYS.filter((_, i) => ahead.has(i));
  return (
    <View
      testID="week-strip"
      accessible
      accessibilityLabel={`This week: ${on.length === 0 ? "no Sessions yet" : `Sessions on ${on.join(", ")}`}${still.length === 0 ? "" : `; planned ${still.join(", ")}`}`}
      className="flex-row"
    >
      {WEEKDAYS.map((day, i) => (
        <View key={day} className={`flex-1 items-center gap-1 rounded-cell py-2 ${i === today ? "bg-surface-raised" : ""}`}>
          <Text className={`font-strong text-caption ${i === today ? "text-text" : "text-text-muted"}`}>{day.slice(0, 1)}</Text>
          <View className="h-7 w-7 items-center justify-center">
            {trained.has(i) ? (
              <View className="h-7 w-7 items-center justify-center rounded-full bg-chosen">
                <Icon name="check" size={18} color={colors["on-chosen"]} />
              </View>
            ) : ahead.has(i) ? (
              <View className="h-7 w-7 rounded-full border-2 border-chosen" />
            ) : (
              <View className="h-1.5 w-1.5 rounded-full bg-text-subtle" />
            )}
          </View>
        </View>
      ))}
    </View>
  );
}
