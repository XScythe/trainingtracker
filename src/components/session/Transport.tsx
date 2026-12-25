import type { ReactNode } from "react";
import { Text, View } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { exerciseNameOf } from "../sessionFormat";
import { RoundButton } from "../ui/RoundButton";

/** The Exercises on either side of the one on show, and what goes to them; after the last one stands adding another. */
export interface Turns {
  previous: SessionExercise | null;
  next: SessionExercise | null;
  onPrevious: () => void;
  onNext: () => void;
}

/** ⏮, to the Exercise before; off on the first. */
export function PreviousExercise({ previous, onPrevious }: Turns) {
  return (
    <RoundButton
      look="plain"
      size="large"
      icon="skip-previous"
      accessibilityLabel={previous ? `Previous Exercise: ${exerciseNameOf(previous)}` : "Previous Exercise"}
      disabled={!previous}
      onPress={onPrevious}
    />
  );
}

/** ⏭, to the Exercise after; ＋ on the last. */
export function NextExercise({ next, onNext }: Turns) {
  return (
    <RoundButton
      look="plain"
      size="large"
      icon={next ? "skip-next" : "plus"}
      accessibilityLabel={next ? `Next Exercise: ${exerciseNameOf(next)}` : "Add Exercise"}
      onPress={onNext}
    />
  );
}

/** The player's controls, as a music player has them: one large in the middle and one on either side, over a line that says what ⏭ goes to. */
export function Transport({ left, right, turns, children }: { left: ReactNode; right: ReactNode; turns?: Turns; children: ReactNode }) {
  return (
    <View className="gap-1">
      <View testID="player-controls" className="flex-row items-center gap-3">
        {left}
        <View className="flex-1">{children}</View>
        {right}
      </View>
      {turns && (
        // ⏭ says the same to a screen reader.
        <View accessible={false} importantForAccessibility="no-hide-descendants">
          <Text testID="next-exercise" numberOfLines={1} className="text-right font-strong text-caption text-text-muted">
            {turns.next ? `Next: ${exerciseNameOf(turns.next)}` : "Add Exercise"}
          </Text>
        </View>
      )}
    </View>
  );
}
