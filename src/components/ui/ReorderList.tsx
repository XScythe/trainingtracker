import { useRef, useState, type ReactNode } from "react";
import { View, type GestureResponderEvent } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon } from "./Icon";

/** What a row's height is taken to be until it has been laid out. */
const ASSUMED_HEIGHT = TOUCH_TARGET;

export type ReorderItem = {
  key: string;
  /** What the handle's accessible name says it moves, e.g. an Exercise's name. */
  label: string;
  /** The row, given its drag handle to place where the row wants it. */
  render: (handle: ReactNode) => ReactNode;
};

type Drag = { from: number; to: number; dy: number };

/** The order after moving the item at `from` to `to`. */
const moved = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const result = [...list];
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item as T);
  return result;
};

/**
 * Rows that are reordered by dragging their handle, as `DESIGN.md` asks instead of Move up and Move down buttons. The row
 * being dragged follows the finger and the rows it passes make room; releasing calls `onReorder` with the new order of the
 * keys. The handle is an adjustable control too, so a screen reader moves a row with its increment and decrement actions.
 */
export function ReorderList({ items, onReorder }: { items: ReorderItem[]; onReorder: (keys: string[]) => void }) {
  const [heights, setHeights] = useState<Record<string, number>>({});
  const startY = useRef(0);
  const dragging = useRef<Drag | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const keys = items.map((i) => i.key);
  const heightOf = (index: number) => heights[keys[index] ?? ""] ?? ASSUMED_HEIGHT;

  const update = (next: Drag | null) => {
    dragging.current = next;
    setDrag(next);
  };
  /** The place the dragged row's middle is over, among the rows where they stood when the drag began. */
  const targetOf = (from: number, dy: number) => {
    let top = 0;
    const tops = keys.map((_, i) => {
      const at = top;
      top += heightOf(i);
      return at;
    });
    const middle = (tops[from] ?? 0) + heightOf(from) / 2 + dy;
    let to = 0;
    for (let i = 0; i < keys.length; i++) if (middle >= (tops[i] ?? 0)) to = i;
    return to;
  };
  const finish = (commit: boolean) => {
    const current = dragging.current;
    update(null);
    if (commit && current && current.from !== current.to) onReorder(moved(keys, current.from, current.to));
  };
  const step = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to >= 0 && to < keys.length) onReorder(moved(keys, index, to));
  };
  /** How far a row stands from its place while another is dragged. */
  const offsetOf = (index: number) => {
    if (!drag) return 0;
    if (index === drag.from) return drag.dy;
    if (drag.from < drag.to && index > drag.from && index <= drag.to) return -heightOf(drag.from);
    if (drag.to < drag.from && index >= drag.to && index < drag.from) return heightOf(drag.from);
    return 0;
  };

  return (
    <View>
      {items.map((item, index) => {
        const handle = (
          <View
            testID="reorder-handle"
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`Reorder ${item.label}`}
            accessibilityValue={{ text: `${index + 1} of ${items.length}` }}
            accessibilityActions={[
              { name: "increment", label: "Move down" },
              { name: "decrement", label: "Move up" },
            ]}
            onAccessibilityAction={(event) => step(index, event.nativeEvent.actionName === "increment" ? 1 : -1)}
            onStartShouldSetResponder={() => true}
            // The finger stays on the handle: neither the list's scrolling nor another view may take the drag from it.
            onResponderTerminationRequest={() => false}
            onResponderGrant={(event: GestureResponderEvent) => {
              startY.current = event.nativeEvent.pageY;
              update({ from: index, to: index, dy: 0 });
              return true;
            }}
            onResponderMove={(event: GestureResponderEvent) => {
              const dy = event.nativeEvent.pageY - startY.current;
              update({ from: index, to: targetOf(index, dy), dy });
            }}
            onResponderRelease={() => finish(true)}
            onResponderTerminate={() => finish(false)}
            style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
            className="items-center justify-center"
          >
            <Icon name="drag" color={colors["text-muted"]} />
          </View>
        );
        const lifted = drag?.from === index;
        return (
          <View
            key={item.key}
            testID="reorder-row"
            onLayout={(event) => {
              const { height } = event.nativeEvent.layout;
              setHeights((all) => (all[item.key] === height ? all : { ...all, [item.key]: height }));
            }}
            style={{ transform: [{ translateY: offsetOf(index) }], zIndex: lifted ? 1 : 0, elevation: lifted ? 4 : 0 }}
            className={lifted ? "bg-surface" : ""}
          >
            {item.render(handle)}
          </View>
        );
      })}
    </View>
  );
}
