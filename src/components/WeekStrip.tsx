import { Text, View } from "react-native";
import { WEEKDAYS, weekdayOf, weekdaysFrom, type Day, type FirstWeekday } from "../domain/training-days";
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
  firstWeekday,
}: {
  sessions: readonly { startedAt: number }[];
  planned: readonly Day[];
  now: number;
  firstWeekday: FirstWeekday;
}) {
  const from = weekStart(now, firstWeekday);
  const trained = new Set(sessions.filter(({ startedAt }) => startedAt >= from).map(({ startedAt }) => weekday(startedAt)));
  const today = weekday(now);
  const ahead = new Set(planned.map(weekdayOf));
  const week = weekdaysFrom(firstWeekday);
  const namesOf = (days: ReadonlySet<number>) => week.filter((day) => days.has(day)).map((day) => WEEKDAYS[day]);
  const on = namesOf(trained);
  const still = namesOf(ahead);
  return (
    <View
      testID="week-strip"
      accessible
      accessibilityLabel={`This week: ${on.length === 0 ? "no Sessions yet" : `Sessions on ${on.join(", ")}`}${still.length === 0 ? "" : `; planned ${still.join(", ")}`}`}
      className="flex-row"
    >
      {week.map((i) => (
        <View key={i} className={`flex-1 items-center gap-1 rounded-cell py-2 ${i === today ? "bg-surface-raised" : ""}`}>
          <Text className={`font-strong text-caption ${i === today ? "text-text" : "text-text-muted"}`}>{WEEKDAYS[i]!.slice(0, 1)}</Text>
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
