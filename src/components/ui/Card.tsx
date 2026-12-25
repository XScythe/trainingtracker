import type { ReactNode } from "react";
import { View } from "react-native";

/** Groups what belongs together. */
export function Card({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View testID={testID} className="gap-3 rounded-card bg-surface p-5">
      {children}
    </View>
  );
}
