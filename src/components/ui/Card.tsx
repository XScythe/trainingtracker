import type { ReactNode } from "react";
import { View } from "react-native";
import { GLASS_EDGE } from "./glassEdge";

/** Groups what belongs together, on a pane the light of the screen comes through. */
export function Card({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View testID={testID} style={GLASS_EDGE} className="gap-3 rounded-card bg-surface/80 p-5">
      {children}
    </View>
  );
}
