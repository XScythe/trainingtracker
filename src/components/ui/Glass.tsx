import { BlurView } from "expo-blur";
import type { ComponentRef, ReactNode, RefObject } from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { GLASS_EDGE } from "./glassEdge";

/** Android blurs what is behind a view from version 12 on; before it, or with nothing to blur, the glass is nearly solid. */
const BLURS = Platform.OS === "android" && Platform.Version >= 31;

/**
 * A bar that floats over what scrolls: what goes under it is blurred and darkened, so that text on it stays readable over anything.
 * `target` is the view it stands over, which must not hold it.
 */
export function Glass({
  target,
  className = "",
  style,
  testID,
  children,
}: {
  target: RefObject<ComponentRef<typeof View> | null> | null;
  className?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children?: ReactNode;
}) {
  const blurs = BLURS && target !== null;
  return (
    <View testID={testID} style={[GLASS_EDGE, style]} className={`overflow-hidden ${className}`}>
      {blurs && (
        <BlurView blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" intensity={60} tint="dark" style={StyleSheet.absoluteFill} />
      )}
      <View className={`absolute inset-0 ${blurs ? "bg-surface/70" : "bg-surface/95"}`} />
      {children}
    </View>
  );
}
