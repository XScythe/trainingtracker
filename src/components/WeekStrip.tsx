import { Text, View } from "react-native";
import { weekStart } from "../domain/weekly-analytics";
import { colors } from "../theme";
import { Icon } from "./ui/Icon";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Monday is 0. */
const weekday = (time: number) => (new Date(time).getDay() + 6) % 7;

/** This week at a glance: a ✓ on each day a finished Session started, a dot on the others, and today on a ground of its own. */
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
      className="flex-row"
    >
      {DAYS.map((day, i) => (
        <View key={day} className={`flex-1 items-center gap-1 rounded-cell py-2 ${i === today ? "bg-surface-raised" : ""}`}>
          <Text className={`font-strong text-caption ${i === today ? "text-text" : "text-text-muted"}`}>{day.slice(0, 1)}</Text>
          <View className="h-7 w-7 items-center justify-center">
            {trained.has(i) ? (
              <View className="h-7 w-7 items-center justify-center rounded-full bg-chosen">
                <Icon name="check" size={18} color={colors["on-chosen"]} />
              </View>
            ) : (
              <View className="h-1.5 w-1.5 rounded-full bg-text-subtle" />
            )}
          </View>
        </View>
      ))}
    </View>
  );
}
