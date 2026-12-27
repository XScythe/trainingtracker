import { useState } from "react";
import { Text, View } from "react-native";
import { addMonths, monthOf, weeksOf } from "../domain/month";
import { WEEKDAYS, weekdaysFrom } from "../domain/training-days";
import { TOUCH_TARGET } from "../theme";
import { useAppData } from "./AppDataProvider";
import { spokenDate } from "./sessionFormat";
import { BottomSheet } from "./ui/BottomSheet";
import { PressArea } from "./ui/PressArea";
import { RoundButton } from "./ui/RoundButton";

/** The most weeks a month has a day in. */
const MOST_WEEKS = 6;

/** A month to choose a day from, up to `latest`. Dates are written year-month-day, so that two compare as text. */
export function DateSheet({
  value,
  latest,
  onPick,
  onClose,
}: {
  value: string;
  latest: string;
  onPick: (date: string) => void;
  onClose: () => void;
}) {
  const api = useAppData();
  const [firstWeekday] = useState(() => api.getFirstWeekday());
  const [month, setMonth] = useState(() => monthOf(value));
  const last = monthOf(latest);
  const isLast = month.year === last.year && month.month === last.month;
  const name = new Date(month.year, month.month - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const day = (date: string) => {
    const chosen = date === value;
    const ahead = date > latest;
    return (
      <PressArea
        accessibilityLabel={spokenDate(date)}
        selected={chosen}
        onPress={ahead ? undefined : () => onPick(date)}
        className="items-center justify-center"
      >
        <View className={`h-10 w-10 items-center justify-center rounded-full ${chosen ? "bg-chosen" : ahead ? "opacity-40" : ""}`}>
          <Text
            maxFontSizeMultiplier={1.2}
            style={{ fontVariant: ["tabular-nums"] }}
            className={`font-strong text-body ${chosen ? "text-on-chosen" : "text-text"}`}
          >
            {Number(date.slice(-2))}
          </Text>
        </View>
      </PressArea>
    );
  };
  return (
    <BottomSheet title="Date" onClose={onClose}>
      <View className="flex-row items-center gap-2">
        <RoundButton look="plain" icon="chevron-left" accessibilityLabel="Month before" onPress={() => setMonth(addMonths(month, -1))} />
        <Text accessibilityLiveRegion="polite" className="flex-1 text-center font-strong text-body text-text">
          {name}
        </Text>
        <RoundButton
          look="plain"
          icon="chevron-right"
          accessibilityLabel="Month after"
          disabled={isLast}
          onPress={() => setMonth(addMonths(month, 1))}
        />
      </View>
      <View>
        <View accessible={false} importantForAccessibility="no-hide-descendants" className="flex-row">
          {weekdaysFrom(firstWeekday).map((weekday) => (
            <Text key={weekday} maxFontSizeMultiplier={1.2} className="flex-1 text-center font-body text-caption text-text-muted">
              {WEEKDAYS[weekday]!.slice(0, 1)}
            </Text>
          ))}
        </View>
        {/* As high for every month, so that ‹ and › stay under the thumb. */}
        <View style={{ minHeight: MOST_WEEKS * TOUCH_TARGET }}>
          {weeksOf(month, firstWeekday).map((week, i) => (
            <View key={i} className="flex-row">
              {week.map((date, weekday) => (
                <View key={weekday} className="flex-1">
                  {date && day(date)}
                </View>
              ))}
            </View>
          ))}
        </View>
      </View>
    </BottomSheet>
  );
}
