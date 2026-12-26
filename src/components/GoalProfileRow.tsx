import type { GoalProfile } from "../domain/program";
import { GoalProfileChoice } from "./GoalChoices";
import { ValueRow } from "./ValueRow";

/** A Goal Profile as a row, opening a sheet of the five to choose from; choosing closes it. */
export function GoalProfileRow({ value, onChange }: { value: GoalProfile | null; onChange: (goalProfile: GoalProfile) => void }) {
  return (
    <ValueRow icon="bullseye-arrow" title="Goal Profile" value={value ?? "Not chosen"}>
      {(close) => (
        <GoalProfileChoice
          selected={value}
          onChoose={(goal) => {
            close();
            onChange(goal);
          }}
        />
      )}
    </ValueRow>
  );
}
