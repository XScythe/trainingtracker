import { useState } from "react";
import { Text, View, type GestureResponderEvent } from "react-native";
import { LARGE_TOUCH_TARGET } from "../../theme";
import { Icon } from "./Icon";

/** The height of a row, which is its handle's press area and how far a drag goes for one place. */
const STEP = LARGE_TOUCH_TARGET;
const ACTIONS = { moveUp: -1, moveDown: 1 } as const;

interface Drag {
  key: string;
  startY: number;
  dy: number;
}

/**
 * A list put in order by dragging each row's handle: the row follows the finger and the ones it passes make room, and
 * letting go moves it there (`onMove`, with its new place from 0). To a screen reader the handle offers Move up and
 * Move down instead. It works inside a scrolling sheet, which does not scroll while a handle is held.
 */
export function ReorderList({
  items,
  onMove,
}: {
  items: readonly { key: string; label: string }[];
  onMove: (key: string, to: number) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const placeAt = (from: number, dy: number) => Math.min(items.length - 1, Math.max(0, from + Math.round(dy / STEP)));
  const from = drag ? items.findIndex((item) => item.key === drag.key) : -1;
  const to = drag ? placeAt(from, drag.dy) : -1;
  /** How far the row at `i` stands from its place while another is dragged, or it is. */
  const shift = (i: number) => {
    if (!drag) return 0;
    if (i === from) return drag.dy;
    if (from < i && i <= to) return -STEP;
    return to <= i && i < from ? STEP : 0;
  };
  const moveTo = (key: string, at: number, place: number) => {
    if (place !== at && place >= 0 && place < items.length) onMove(key, place);
  };

  return (
    <View>
      {items.map(({ key, label }, i) => (
        <View
          key={key}
          testID="reorder-row"
          style={{ height: STEP, transform: [{ translateY: shift(i) }], zIndex: i === from ? 1 : 0 }}
          className={`flex-row items-center gap-2 rounded-card ${i === from ? "bg-surface-raised" : ""}`}
        >
          <Text numberOfLines={1} className="flex-1 font-strong text-body text-text">
            {label}
          </Text>
          <View
            accessible
            accessibilityLabel={`Reorder ${label}`}
            accessibilityHint="Drag, or choose Move up or Move down"
            accessibilityActions={[
              ...(i > 0 ? [{ name: "moveUp", label: "Move up" }] : []),
              ...(i < items.length - 1 ? [{ name: "moveDown", label: "Move down" }] : []),
            ]}
            onAccessibilityAction={({ nativeEvent: { actionName } }) => moveTo(key, i, i + ACTIONS[actionName as keyof typeof ACTIONS])}
            onStartShouldSetResponder={() => true}
            // Returning true keeps the sheet from scrolling under the drag.
            onResponderGrant={({ nativeEvent: { pageY } }: GestureResponderEvent) => {
              setDrag({ key, startY: pageY, dy: 0 });
              return true;
            }}
            onResponderMove={({ nativeEvent: { pageY } }) => setDrag((held) => held && { ...held, dy: pageY - held.startY })}
            onResponderRelease={({ nativeEvent: { pageY } }) => {
              setDrag(null);
              if (drag) moveTo(key, i, placeAt(i, pageY - drag.startY));
            }}
            onResponderTerminationRequest={() => false}
            onResponderTerminate={() => setDrag(null)}
            style={{ minHeight: STEP, minWidth: STEP }}
            className="items-center justify-center"
          >
            <Icon name="drag" />
          </View>
        </View>
      ))}
    </View>
  );
}
