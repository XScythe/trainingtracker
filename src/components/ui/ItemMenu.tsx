import { useState } from "react";
import { Pressable } from "react-native";
import { TOUCH_TARGET } from "../../theme";
import { BottomSheet } from "./BottomSheet";
import { Icon } from "./Icon";
import { ListRow } from "./ListRow";

export type ItemMenuItem = { label: string; onPress: () => void; danger?: boolean };

/**
 * The ⋮ at the end of an item's row, for what is done to that item: rename, duplicate, delete. The items open as a sheet
 * titled with the item's name; the destructive one goes last, in `danger`. Each item's accessible name ends with `name`,
 * e.g. "Delete Upper A".
 */
export function ItemMenu({ name, items }: { name: string; items: ItemMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`More options ${name}`}
        onPress={() => setOpen(true)}
        style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
        className="items-center justify-center active:opacity-80"
      >
        <Icon name="dots-vertical" />
      </Pressable>
      {open && (
        <BottomSheet title={name} onClose={close}>
          {items.map((item) => (
            <ListRow
              key={item.label}
              title={item.label}
              name={name}
              chevron={false}
              {...(item.danger ? { tone: "danger" as const } : {})}
              onPress={() => {
                close();
                item.onPress();
              }}
            />
          ))}
        </BottomSheet>
      )}
    </>
  );
}
