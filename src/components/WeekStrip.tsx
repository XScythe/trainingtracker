import { Text, View } from "react-native";
import { weekStart } from "../domain/weekly-analytics";
import { colors } from "../theme";
import { Icon } from "./ui/Icon";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Monday is 0. */
const weekday = (time: number) => (new Date(time).getDay() + 6) % 7;

/** This week at a glance: a ✓ on each day a finished Session started, and today named in full `text`. */
export function WeekStrip({ sessions, now }: { sessions: readonly { startedAt: number }[]; now: number }) {
  const from = weekStart(now);
  const trained = new Set(sessions.filter(({ startedAt }) => startedAt >= from).map(({ startedAt }) => weekday(startedAt)));
  const today = weekday(now);
  const on = DAYS.filter((_, i) => trained.has(i));
  return (
    <View
      testID="week-strip"
      accessible
      accessibilityLabel={on.length === 0 ? "This week: no Sessions yet" : `This week: Sessions on ${on.join(", ")}`}
      className="flex-row justify-between"
    >
      {DAYS.map((day, i) => (
        <View key={day} className="items-center gap-1.5">
          <View className={`h-9 w-9 items-center justify-center rounded-full ${trained.has(i) ? "bg-tonal" : "bg-surface"}`}>
            {trained.has(i) && <Icon name="check" size={20} color={colors["on-tonal"]} />}
          </View>
          <Text className={`font-strong text-caption ${i === today ? "text-text" : "text-text-muted"}`}>{day.slice(0, 1)}</Text>
        </View>
      ))}
    </View>
  );
}
