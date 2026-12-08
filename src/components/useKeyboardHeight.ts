import { useEffect, useState } from "react";
import { Keyboard } from "react-native";

/**
 * How much of the screen the open keyboard covers, 0 while it is closed. Android draws it over the app without resizing
 * it, so a list that is typed over ends in this much room, for its last results to scroll above the keyboard.
 */
export function useKeyboardHeight() {
  const [height, setHeight] = useState(() => Keyboard.metrics()?.height ?? 0);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", (event) => setHeight(event.endCoordinates.height));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}
