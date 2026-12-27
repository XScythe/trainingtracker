import { Text, View } from "react-native";
import { durationText, spokenDuration, wholeMinutes } from "../../domain/duration";
import { sessionTime, type Pace, type SessionLength } from "../../domain/session-length";
import { colors } from "../../theme";
import { LengthChips } from "../ExpectedLength";
import { timeOfDay } from "../sessionFormat";
import { BottomSheet } from "../ui/BottomSheet";
import { Icon, type IconName } from "../ui/Icon";
import { NumberDisplay } from "../ui/NumberDisplay";
import { useNow } from "./useNow";

/** How a pace is said: by its color, by its clock for who cannot tell the colors apart, and in words. */
const PACES: Record<Pace | "none", { icon: IconName; color: keyof typeof colors; title: string }> = {
  "on-pace": { icon: "clock-check-outline", color: "accent", title: "On pace" },
  long: { icon: "clock-alert-outline", color: "warning", title: "Taking long" },
  quick: { icon: "clock-fast", color: "info", title: "Going fast" },
  none: { icon: "clock-outline", color: "text-muted", title: "Session time" },
};

/** The Session's time as it passes, and what it says so far. */
export function useSessionTime(length: SessionLength, since: number, beat: number) {
  const seconds = Math.max(0, Math.floor((useNow(beat) - since) / 1000));
  const time = sessionTime(length, seconds);
  const { title } = PACES[time.pace ?? "none"];
  const spoken = `Session time ${spokenDuration(wholeMinutes(seconds))}${time.pace ? `, ${title.toLowerCase()}` : ""}`;
  return { ...time, seconds, spoken };
}

/** The Session's time behind a small clock, both in the color of its pace. */
export function Elapsed({ seconds, pace }: { seconds: number; pace: Pace | null }) {
  const { icon, color } = PACES[pace ?? "none"];
  return (
    <View className="flex-row items-center gap-1">
      <Icon name={icon} size={16} color={colors[color]} />
      <Text
        testID="session-elapsed"
        style={{ fontVariant: ["tabular-nums"] }}
        className={`font-display text-row ${pace === "long" ? "text-warning" : pace === "quick" ? "text-info" : pace ? "text-accent" : "text-text"}`}
      >
        {durationText(wholeMinutes(seconds))}
      </Text>
    </View>
  );
}

const minutesText = (seconds: number) => durationText(Math.max(1, Math.round(seconds / 60)) * 60);

/** What the pace means and what to do about it. */
function advice(pace: Pace | null, off: number, planned: boolean): string {
  if (pace === "long") return `About ${minutesText(off)} over. Shorter rests or one Exercise less makes up for it.`;
  if (pace === "quick") return `About ${minutesText(-off)} early. Take your whole rests: they are what the next set is done with.`;
  if (pace === "on-pace") return "It ends about when expected.";
  return planned ? "Log a set to see the pace." : "Choose a length to see whether it takes too long.";
}

/** What the color of the Session's time says: the time, when it ends, how that was worked out, and the length it is held against. */
export function SessionTimeSheet({
  length,
  since,
  setsLeft,
  onChange,
  onClose,
}: {
  length: SessionLength;
  since: number;
  setsLeft: number;
  onChange: (minutes: number | null) => void;
  onClose: () => void;
}) {
  const { seconds, expectedSeconds, projectedSeconds, pace } = useSessionTime(length, since, since);
  const left = projectedSeconds - seconds;
  const figure = (label: string, value: string) => (
    <View className="flex-1">
      <NumberDisplay size="title" oneLine label={label} value={value} />
    </View>
  );
  return (
    <BottomSheet title={PACES[pace ?? "none"].title} onClose={onClose}>
      <View testID="session-time" className="flex-row gap-2 py-2">
        {figure("So far", durationText(wholeMinutes(seconds)))}
        {expectedSeconds !== null && figure("Expected", minutesText(expectedSeconds))}
        {setsLeft > 0 && figure("Ends about", timeOfDay(since + projectedSeconds * 1000))}
      </View>
      <Text className="font-body text-body text-text">
        {advice(pace, projectedSeconds - (expectedSeconds ?? projectedSeconds), length.planned)}
      </Text>
      {setsLeft > 0 && (
        <Text className="font-body text-caption text-text-muted">
          {`${setsLeft} ${setsLeft === 1 ? "set" : "sets"} left, about ${minutesText(left)} with rests and setting up.`}
        </Text>
      )}
      <Text className="pt-2 font-strong text-body text-text">Expected length</Text>
      <LengthChips value={length.expectedMinutes} onChange={onChange} />
    </BottomSheet>
  );
}
