import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { Button } from "./ui/Button";

/** How many rows are read at a glance. */
const SHOWN = 5;

/** The first few of `rows`, and a button for the rest of them; `what` names them. One row more than fits is shown rather than folded. */
export function Folded({ rows, what }: { rows: readonly ReactNode[]; what: string }) {
  const [open, setOpen] = useState(false);
  const folds = rows.length > SHOWN + 1;
  return (
    <View className="gap-3">
      {folds && !open ? rows.slice(0, SHOWN) : rows}
      {folds && (
        <Button
          icon={open ? "chevron-up" : "chevron-down"}
          label={open ? "Show fewer" : `${rows.length - SHOWN} more ${what}`}
          onPress={() => setOpen(!open)}
        />
      )}
    </View>
  );
}
