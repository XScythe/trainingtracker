import { useState, type ReactNode } from "react";
import { Keyboard, Text } from "react-native";
import { BottomSheet } from "./ui/BottomSheet";
import type { IconName } from "./ui/Icon";
import { ListRow } from "./ui/ListRow";

/**
 * A setting as a row that says its value and opens a sheet of its choices, which `children` draws and closes. With an icon the value stands
 * under the title; without, as in a form, beside it.
 */
export function ValueRow({
  title,
  value,
  icon,
  children,
}: {
  title: string;
  value: string;
  icon?: IconName;
  children: (close: () => void) => ReactNode;
}) {
  const [choosing, setChoosing] = useState(false);
  const close = () => setChoosing(false);
  return (
    <>
      <ListRow
        title={title}
        accessibilityLabel={`${title}: ${value}`}
        {...(icon ? { icon, subtitle: value } : { trailing: <Text className="font-body text-body text-text-muted">{value}</Text> })}
        onPress={() => {
          // The keyboard would leave the choices little room.
          Keyboard.dismiss();
          setChoosing(true);
        }}
      />
      {choosing && (
        <BottomSheet title={title} onClose={close}>
          {children(close)}
        </BottomSheet>
      )}
    </>
  );
}
