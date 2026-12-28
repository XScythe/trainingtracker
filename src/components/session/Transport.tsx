import type { ReactNode } from "react";
import { View } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { exerciseNameOf } from "../sessionFormat";
import { RoundButton } from "../ui/RoundButton";

/** The Exercises on either side of the one on show, and what goes to them; after the last one stands adding another. */
export interface Turns {
  previous: SessionExercise | null;
  next: SessionExercise | null;
  onPrevious: () => void;
  onNext: () => void;
  /** Leaves out the planned sets the Exercise on show still has, and goes on; null where it has none. */
  onSkip: (() => void) | null;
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

/** ⏭, on to the Exercise after, without the planned sets left of this one; a dumbbell, for a new Exercise, where nothing is left to go on from or to: ＋ beside it adds a set. */
export function NextExercise({ next, onNext, onSkip }: Turns) {
  const goesTo = next ? `Next Exercise: ${exerciseNameOf(next)}` : "Add Exercise";
  return (
    <RoundButton
      look="plain"
      size="large"
      icon={next || onSkip ? "skip-next" : "dumbbell"}
      accessibilityLabel={onSkip && !next ? "Skip the sets left" : goesTo}
      {...(onSkip && { accessibilityHint: "Skips the sets left" })}
      onPress={onSkip ?? onNext}
    />
  );
}

/** The player's controls, as a music player has them: one large in the middle and one on either side. */
export function Transport({ left, right, children }: { left: ReactNode; right: ReactNode; children: ReactNode }) {
  return (
    <View testID="player-controls" className="flex-row items-center gap-3">
      {left}
      <View className="flex-1">{children}</View>
      {right}
    </View>
  );
}
