import type { ReactNode } from "react";
import { View } from "react-native";

/**
 * A row of a list that is put together: its drag handle, what it is, and its ⋮. The two at its ends reach into the padding of the screen
 * around it, so that a photo and a name have room between them at 320 dp.
 */
export function EditableRow({ handle, menu, children }: { handle: ReactNode; menu: ReactNode; children: ReactNode }) {
  return (
    <View className="-mx-3 flex-row items-center">
      {handle}
      <View className="flex-1">{children}</View>
      {menu}
    </View>
  );
}
