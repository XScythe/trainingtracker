import { useState, type ReactNode } from "react";
import { Keyboard, Text, View } from "react-native";
import type { WeighIn } from "../data/weigh-ins";
import { dateText, timeOnDate, weighInProblems, type WeighInInput } from "../domain/trend-weight";
import { displayToKg, formatWeight, kg, kgToDisplay, typedNumber, type Kg, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { DateSheet } from "./DateSheet";
import { formatDate, spokenDate } from "./sessionFormat";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { NumberField } from "./ui/NumberField";
import { PressArea } from "./ui/PressArea";
import { RoundButton } from "./ui/RoundButton";
import { Screen } from "./ui/Screen";

/** A weight outside these is a slip of the finger, such as 8 for 80. */
const MIN_BODY_WEIGHT_KG = kg(20);
const MAX_BODY_WEIGHT_KG = kg(500);
/** What a stepper adds or takes away. */
const WEIGHT_STEP = 0.1;

// Outside the component: the clock is read when the user acts, which render purity rules cannot tell from render.
const currentTime = () => Date.now();

/**
 * The kg a typed weight stands for; null when blank, NaN when it is not a number or no body weight. A weight left as
 * it was filled from `filledFromKg` is that weight itself: neither the display unit nor its rounding would say it exactly.
 */
function typedWeightKg(text: string, unit: WeightUnit, filledFromKg: Kg | null): Kg | null {
  if (text.trim() === "") return null;
  if (filledFromKg !== null && text === formatWeight(filledFromKg, unit)) return filledFromKg;
  const typed = typedNumber(text);
  return typed >= kgToDisplay(MIN_BODY_WEIGHT_KG, unit) && typed <= kgToDisplay(MAX_BODY_WEIGHT_KG, unit)
    ? displayToKg(typed, unit)
    : kg(Number.NaN);
}

/** The Weigh-in as entered, judged at the time `now`; null while it cannot be saved. `kept` is the stored time of a date left as it was. */
function weighInFrom(weightKg: Kg | null, date: string, kept: number | null, now: number): WeighInInput | null {
  const recordedAt = kept ?? timeOnDate(date, now);
  if (weightKg === null || recordedAt === null) return null;
  const input = { weightKg, recordedAt };
  return weighInProblems(input, now).length === 0 ? input : null;
}

/**
 * A screen to enter one Weigh-in: its weight in the user's unit and its date, today unless changed. `initial` is the Weigh-in
 * being edited, or null for a new one. `intro` goes above the fields, `children` below them and `actions` above saving.
 */
export function WeighInForm({
  initial,
  startKg,
  onSave,
  autoFocus = false,
  topInset = false,
  intro,
  actions,
  children,
}: {
  initial: WeighIn | null;
  /** What the steppers count from in a new one: the last weight. */
  startKg?: Kg | undefined;
  onSave: (input: WeighInInput) => void;
  autoFocus?: boolean;
  topInset?: boolean;
  intro?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const unit = useAppData().getWeightUnit() ?? "kg";
  const [weight, setWeight] = useState(() => (initial ? formatWeight(initial.weightKg, unit) : ""));
  // The time the date is judged against while rendering: when the screen opened, or when the date was last changed.
  const [now, setNow] = useState(() => currentTime());
  const [startDate] = useState(() => dateText(initial?.recordedAt ?? now));
  const [date, setDate] = useState(startDate);
  const [choosingDate, setChoosingDate] = useState(false);

  // Said once Save was pressed: while a weight is being typed it is not wrong yet.
  const [refused, setRefused] = useState(false);
  const min = Math.ceil(kgToDisplay(MIN_BODY_WEIGHT_KG, unit));
  const max = Math.floor(kgToDisplay(MAX_BODY_WEIGHT_KG, unit));

  // A date left as it was keeps what is stored: the day alone would not say it exactly.
  const weightKg = typedWeightKg(weight, unit, initial?.weightKg ?? null);
  const kept = initial && date === startDate ? initial.recordedAt : null;
  const changeDate = (text: string) => {
    setDate(text);
    setNow(currentTime());
  };
  /** The day `by` days from the one chosen; null when that is after today. */
  const dayFrom = (by: number) => {
    const [year, month, day] = date.split("-").map(Number);
    const next = dateText(new Date(year!, month! - 1, day! + by, 12).getTime());
    return timeOnDate(next, now) === null ? null : next;
  };
  const dayButton = (icon: "chevron-left" | "chevron-right", label: string, day: string | null) => (
    <RoundButton look="plain" icon={icon} accessibilityLabel={label} disabled={day === null} onPress={() => day && changeDate(day)} />
  );
  const save = () => {
    // Judged again now: a new Weigh-in dated today is recorded at the time it is saved.
    const input = weighInFrom(weightKg, date, kept, currentTime());
    if (input) onSave(input);
    else setRefused(true);
  };

  return (
    <Screen
      topInset={topInset}
      footer={
        <>
          {actions}
          <Button variant="primary" size="large" label="Save Weigh-in" disabled={weightKg === null} onPress={save} />
        </>
      }
    >
      {intro}
      <NumberField
        label={`Weight (${unit})`}
        value={weight}
        onChange={(text) => {
          setWeight(text);
          setRefused(false);
        }}
        min={min}
        max={max}
        start={startKg === undefined ? null : Number(formatWeight(startKg, unit))}
        step={WEIGHT_STEP}
        autoFocus={autoFocus}
        onSubmit={save}
      />
      {refused && Number.isNaN(weightKg) && (
        <Text accessibilityLiveRegion="polite" className="font-body text-caption text-danger">
          {`Enter a weight from ${min} to ${max} ${unit}.`}
        </Text>
      )}
      <View className="gap-1">
        <Text className="font-body text-caption text-text-muted">Date</Text>
        <View className="flex-row items-center gap-2">
          {dayButton("chevron-left", "Day before", dayFrom(-1))}
          <PressArea
            testID="weigh-in-date"
            accessibilityLabel={`Date ${spokenDate(date)}`}
            onPress={() => {
              Keyboard.dismiss();
              setChoosingDate(true);
            }}
            className="flex-1 flex-row items-center justify-center gap-2 rounded-control bg-surface-raised px-2"
          >
            <Icon name="calendar-outline" size={18} />
            <Text numberOfLines={1} className="shrink font-strong text-body text-text">
              {date === dateText(now) ? "Today" : formatDate(timeOnDate(date, now) ?? now)}
            </Text>
          </PressArea>
          {dayButton("chevron-right", "Day after", dayFrom(1))}
        </View>
      </View>
      {children}
      {choosingDate && (
        <DateSheet
          value={date}
          latest={dateText(now)}
          onPick={(day) => {
            changeDate(day);
            setChoosingDate(false);
          }}
          onClose={() => setChoosingDate(false)}
        />
      )}
    </Screen>
  );
}
