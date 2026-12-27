import { useEffect, useState } from "react";
import { Keyboard } from "react-native";
import { fieldInFocus } from "./ui/fieldInFocus";

/**
 * How much of the screen the open keyboard covers, above the bottom safe area inset; 0 while it is closed. With no field in focus, a
 * keyboard still up is on its way out: a screen opened from a search takes its full height at once.
 */
export function useKeyboardHeight() {
  const [height, setHeight] = useState(() => (fieldInFocus() ? (Keyboard.metrics()?.height ?? 0) : 0));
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
