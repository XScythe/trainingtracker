import type { ReactNode } from "react";
import { View } from "react-native";
import { BottomSheet } from "../ui/BottomSheet";
import { ListRow } from "../ui/ListRow";

/** What can still be changed of an unfinished Session's plan. */
export interface PlanChanges {
  onSwap: () => void;
  onSkip: () => void;
  /** Opens the reordering of the Session's Exercises; null when there is only one. */
  onReorder: (() => void) | null;
}

/** An Exercise's actions beside logging its sets: its helpers, where they apply, and the changes to the plan. Each closes the sheet. */
export function ExerciseMenu({
  name,
  onDemo,
  onPlates,
  onWarmUp,
  changes,
  children,
  onClose,
}: {
  name: string;
  /** Each null when it does not apply to the Exercise as it is. */
  onDemo: (() => void) | null;
  onPlates: (() => void) | null;
  onWarmUp: (() => void) | null;
  changes: PlanChanges | null;
  /** Rows about the whole Session, after the Exercise's own. */
  children?: ReactNode;
  onClose: () => void;
}) {
  const row = (title: string, action: (() => void) | null) => (
    <ListRow
      chevron={false}
      title={title}
      name={name}
      disabled={action === null}
      onPress={() => {
        onClose();
        action?.();
      }}
    />
  );
  return (
    <BottomSheet title={name} onClose={onClose}>
      <View>
        {onDemo && row("Demo", onDemo)}
        {onPlates && row("Plates", onPlates)}
        {onWarmUp && row("Warm-up", onWarmUp)}
        {changes && (
          <>
            {row("Swap", changes.onSwap)}
            {row("Reorder", changes.onReorder)}
            {row("Skip", changes.onSkip)}
          </>
        )}
        {children}
      </View>
    </BottomSheet>
  );
}
