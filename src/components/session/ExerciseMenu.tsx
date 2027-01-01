import type { ReactNode } from "react";
import { View } from "react-native";
import { BottomSheet } from "../ui/BottomSheet";
import type { IconName } from "../ui/Icon";
import { ListRow } from "../ui/ListRow";

/** What can still be changed of an unfinished Session's plan. */
export interface PlanChanges {
  onSwap: () => void;
  onSkip: () => void;
  /** Opens the reordering of the Session's Exercises; null when there is only one. */
  onReorder: (() => void) | null;
  /** Opens what the Exercise is done back to back with; null when it is the only one. */
  onSuperset: (() => void) | null;
}

/** An Exercise's actions beside logging its sets: its helpers, where they apply, and the changes to the plan. Each closes the sheet. */
export function ExerciseMenu({
  name,
  onDemo,
  onPlates,
  onWarmUp,
  changes,
  children,
  onRemove,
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
  /** Takes the Exercise out of the Session; null once the plan can no longer change. */
  onRemove: (() => void) | null;
  onClose: () => void;
}) {
  const row = (icon: IconName, title: string, action: (() => void) | null, tone?: "danger") => (
    <ListRow
      chevron={false}
      icon={icon}
      title={title}
      name={name}
      {...(tone && { tone })}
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
        {onDemo && row("play-circle-outline", "How to", onDemo)}
        {onPlates && row("weight", "Plates", onPlates)}
        {onWarmUp && row("fire", "Warm-up", onWarmUp)}
        {changes && (
          <>
            {row("swap-horizontal", "Swap", changes.onSwap)}
            {row("swap-vertical", "Reorder", changes.onReorder)}
            {row("link-variant", "Superset", changes.onSuperset)}
            {row("skip-forward-outline", "Skip", changes.onSkip)}
          </>
        )}
        {children}
        {/* Last of all, being the one that destroys. */}
        {onRemove && row("trash-can-outline", "Remove", onRemove, "danger")}
      </View>
    </BottomSheet>
  );
}
