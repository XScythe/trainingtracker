import type { BottomTabBarProps } from "expo-router/js-tabs";
import type { ReactNode } from "react";
import { Animated, Pressable, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../../theme";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { barsGone, useBarsForScreenReader, useBlurTarget } from "./bars";
import { Glass } from "./Glass";
import { Icon, type IconName } from "./Icon";

const TAB_BAR_HEIGHT = 56;
/** Between the bar and what is around it, in dp. */
const GAP = 8;
/** How far it slides as it leaves: what stands above it ends up in its place. */
export const TAB_BAR_SLIDE = TAB_BAR_HEIGHT + GAP;

export interface Tab {
  title: string;
  icon: IconName;
  testID: string;
}

/**
 * The tabs in a glass pill over the screen, which slides away with the header; `above` stands on it and takes its place then.
 * `onCovered` hears how much of the screen it all covers.
 */
export function TabBar({
  state,
  emitter,
  navigateToTab,
  tabs,
  above,
  onCovered,
}: Pick<BottomTabBarProps, "state" | "emitter" | "navigateToTab"> & {
  tabs: Record<string, Tab>;
  above?: ReactNode;
  onCovered: (height: number) => void;
}) {
  const { bottom } = useSafeAreaInsets();
  const target = useBlurTarget();
  useBarsForScreenReader();
  // The keyboard is drawn over the app, and each screen ends above it.
  if (useKeyboardHeight() > 0) return null;
  const away = (outputRange: number[]) => barsGone.interpolate({ inputRange: [0, 1], outputRange });
  return (
    <Animated.View
      pointerEvents="box-none"
      onLayout={({ nativeEvent }) => onCovered(nativeEvent.layout.height)}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        gap: GAP,
        paddingHorizontal: 16,
        paddingBottom: bottom + GAP,
        // What scrolls fades out behind the bar, rather than showing as a cut line of text around it.
        backgroundImage: `linear-gradient(to bottom, ${colors.bg}00, ${colors.bg})`,
        transform: [{ translateY: away([0, TAB_BAR_SLIDE]) }],
      }}
    >
      {above}
      <Animated.View style={{ opacity: away([1, 0]), transform: [{ scale: away([1, 0.9]) }] }}>
        <Glass target={target} style={{ height: TAB_BAR_HEIGHT }} className="flex-row rounded-full p-1">
          {state.routes.map((route, index) => {
            const tab = tabs[route.name];
            if (!tab) return null;
            const focused = state.index === index;
            return (
              <Pressable
                key={route.key}
                testID={tab.testID}
                role="tab"
                accessibilityLabel={tab.title}
                accessibilityState={{ selected: focused }}
                onPress={() => {
                  const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                  if (!focused && !event.defaultPrevented) navigateToTab(route.key);
                }}
                className={`flex-1 items-center justify-center rounded-full active:opacity-80 ${focused ? "bg-tonal" : ""}`}
              >
                <Icon name={tab.icon} size={20} color={colors[focused ? "on-tonal" : "text-muted"]} />
                <Text
                  maxFontSizeMultiplier={1.2}
                  numberOfLines={1}
                  className={`font-strong text-caption ${focused ? "text-on-tonal" : "text-text-muted"}`}
                >
                  {tab.title}
                </Text>
              </Pressable>
            );
          })}
        </Glass>
      </Animated.View>
    </Animated.View>
  );
}
