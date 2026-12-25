import { useState } from "react";
import { Text } from "react-native";
import { typedNumber } from "../domain/units";
import { Button } from "./ui/Button";
import { NumberField } from "./ui/NumberField";
import { durationText } from "../domain/duration";
import type { IconName } from "./ui/Icon";
import { ListRow } from "./ui/ListRow";
import { ValueRow } from "./ValueRow";

const seconds = (from: number, to: number, step: number) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
/** The rests offered, none to ten minutes: finest where rests are told apart, the shorter ones. */
const REST_CHOICES = [...seconds(0, 180, 15), ...seconds(210, 300, 30), ...seconds(360, 600, 60)];

/** The longest rest that can be typed, in seconds. */
const LONGEST_REST = 3600;

/** A rest that is not among those offered, typed in seconds. */
function OtherRest({ value, onChoose }: { value: number; onChoose: (restSeconds: number) => void }) {
  const [typed, setTyped] = useState(String(value));
  const rest = typed.trim() === "" ? NaN : typedNumber(typed);
  const valid = Number.isInteger(rest) && rest >= 0 && rest <= LONGEST_REST;
  return (
    <>
      <NumberField label="Rest (s)" value={typed} onChange={setTyped} min={0} max={LONGEST_REST} step={5} integer />
      <Text className="text-center font-body text-body text-text-muted">
        {valid ? durationText(rest) : `A whole number from 0 to ${LONGEST_REST}`}
      </Text>
      <Button variant="primary" size="large" label="Done" disabled={!valid} onPress={() => onChoose(rest)} />
    </>
  );
}

/** The sheet's content: the rests offered, then a way to type another. */
function RestChoices({ value, saved, onChoose }: { value: number; saved: number; onChoose: (restSeconds: number) => void }) {
  const [typing, setTyping] = useState(false);
  if (typing) return <OtherRest value={value} onChoose={onChoose} />;
  const choices = [...new Set([...REST_CHOICES, saved, value])].sort((a, b) => a - b);
  return (
    <>
      {choices.map((choice) => (
        <ListRow
          key={choice}
          title={durationText(choice)}
          {...(choice === 0 && { subtitle: "No Rest Timer" })}
          selected={choice === value}
          onPress={() => onChoose(choice)}
        />
      ))}
      <ListRow title="Another rest" icon="pencil-outline" onPress={() => setTyping(true)} />
    </>
  );
}

/**
 * A rest as a value that opens a sheet of durations; choosing closes it. A rest that is not among them, `saved` or chosen, is offered in its
 * place, and any other can be typed.
 */
export function RestRow({
  title,
  icon,
  value,
  saved,
  onChange,
}: {
  title: string;
  icon?: IconName;
  value: number;
  saved: number;
  onChange: (restSeconds: number) => void;
}) {
  return (
    <ValueRow title={title} value={durationText(value)} {...(icon && { icon })}>
      {(close) => (
        <RestChoices
          value={value}
          saved={saved}
          onChoose={(choice) => {
            close();
            onChange(choice);
          }}
        />
      )}
    </ValueRow>
  );
}
