import { LENGTH_CHOICES, roughSeconds } from "../domain/session-length";
import { durationText } from "../domain/duration";
import { Chip } from "./ui/Chip";
import { ListRow } from "./ui/ListRow";
import { ChipRow } from "./ui/ChipRow";
import { ValueRow } from "./ValueRow";

const lengthText = (minutes: number) => durationText(minutes * 60);
/** The lengths offered, with one chosen that is not among them, e.g. from a Backup. */
const choicesWith = (value: number | null) =>
  value === null ? [...LENGTH_CHOICES] : [...new Set([...LENGTH_CHOICES, value])].sort((a, b) => a - b);

/** How long the live Session should take, on one line: by its sets, or a length chosen. */
export function LengthChips({ value, onChange }: { value: number | null; onChange: (minutes: number | null) => void }) {
  return (
    <ChipRow label="Expected length">
      <Chip label="Auto" accessibilityLabel="Expected length by the sets" selected={value === null} onPress={() => onChange(null)} />
      {choicesWith(value).map((minutes) => (
        <Chip key={minutes} label={lengthText(minutes)} name="expected" selected={minutes === value} onPress={() => onChange(minutes)} />
      ))}
    </ChipRow>
  );
}

/** A Workout Template's expected length as a value that opens its choices; without one it is worked out from the sets. */
export function LengthRow({
  value,
  estimateSeconds,
  onChange,
}: {
  value: number | null;
  /** What its sets take. */
  estimateSeconds: number;
  onChange: (minutes: number | null) => void;
}) {
  const estimate = `About ${durationText(roughSeconds(estimateSeconds))}`;
  return (
    <ValueRow title="Expected length" icon="clock-outline" value={value === null ? estimate : lengthText(value)}>
      {(close) => {
        const choose = (minutes: number | null) => {
          close();
          onChange(minutes);
        };
        return (
          <>
            <ListRow title="By its sets" subtitle={estimate} selected={value === null} onPress={() => choose(null)} />
            {choicesWith(value).map((minutes) => (
              <ListRow key={minutes} title={lengthText(minutes)} selected={minutes === value} onPress={() => choose(minutes)} />
            ))}
          </>
        );
      }}
    </ValueRow>
  );
}
