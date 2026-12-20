import { useState } from "react";
import { Text } from "react-native";
import { GOAL_PROFILES, type GoalProfile } from "../domain/program";
import { BottomSheet } from "./ui/BottomSheet";
import { ListRow } from "./ui/ListRow";

/** A Program's Goal Profile as a row, opening a sheet of the five to choose from; choosing closes it. */
export function GoalProfileRow({ value, onChange }: { value: GoalProfile; onChange: (goalProfile: GoalProfile) => void }) {
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <ListRow
        title="Goal Profile"
        accessibilityLabel={`Goal Profile: ${value}`}
        trailing={<Text className="font-body text-body text-text-muted">{value}</Text>}
        onPress={() => setChoosing(true)}
      />
      {choosing && (
        <BottomSheet title="Goal Profile" onClose={() => setChoosing(false)}>
          {GOAL_PROFILES.map((goal) => (
            <ListRow
              key={goal}
              title={goal}
              selected={goal === value}
              onPress={() => {
                setChoosing(false);
                onChange(goal);
              }}
            />
          ))}
        </BottomSheet>
      )}
    </>
  );
}
