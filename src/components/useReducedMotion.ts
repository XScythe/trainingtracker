import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** Whether the phone is set to remove animations. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let shown = true;
    // Most phones are not, which is what the state says already.
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => on && shown && setReduced(true));
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      shown = false;
      listener.remove();
    };
  }, []);
  return reduced;
}
