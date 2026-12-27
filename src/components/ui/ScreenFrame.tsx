import { BlurTargetView } from "expo-blur";
import { useFocusEffect } from "expo-router";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, TOUCH_TARGET } from "../../theme";
import { useOnForeground } from "../useFocusedRead";
import { BarSpace, useBarSpace } from "./barSpace";
import { barsGone, setBlurTarget, showBars } from "./bars";
import { Glass } from "./Glass";
import { HeaderButton } from "./HeaderButton";

/** The header below the system's status bar, in dp. */
const HEADER_HEIGHT = TOUCH_TARGET;
/** The header of a tab's own first screen, which holds a larger title and the day. */
const ROOT_HEADER_HEIGHT = 60;
const FADE_MS = 150;

interface Frame {
  /** What the header covers of the screen's top, in dp. */
  top: number;
  /** Whether anything of the screen has gone under the header. */
  onOver: (over: boolean) => void;
}
const FrameContext = createContext<Frame | null>(null);
/** The header over this screen; null where there is none. */
export const useFrame = () => use(FrameContext);

/** For a window of its own over a screen, which that screen's header and tab bar do not reach. */
export function Unframed({ children }: { children: ReactNode }) {
  return (
    <FrameContext value={null}>
      <BarSpace value={null}>{children}</BarSpace>
    </FrameContext>
  );
}

const dayName = () => new Date(Date.now()).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** The title of a tab's first screen, large, with what day it is under it: where a tab begins, told at a glance from a screen within it. */
function RootTitle({ title }: { title: string }) {
  const [day, setDay] = useState(dayName);
  useOnForeground(useCallback(() => setDay(dayName()), []));
  return (
    <View className="flex-1 pl-3">
      <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.2} className="font-display text-title text-text">
        {title}
      </Text>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.2} className="font-body text-caption text-text-muted">
        {day}
      </Text>
    </View>
  );
}

/**
 * A screen of a stack under its header: the title and what stands beside it, on nothing while the screen is at its top, and on glass
 * once something is under them. It leaves with the tab bar as the screen is read on.
 */
export function ScreenFrame({
  title,
  actions,
  onBack,
  children,
}: {
  title: string;
  actions?: ReactNode;
  onBack: (() => void) | null;
  children: ReactNode;
}) {
  const { top: inset } = useSafeAreaInsets();
  const root = useBarSpace() !== null && onBack === null;
  const top = inset + (root ? ROOT_HEADER_HEIGHT : HEADER_HEIGHT);
  const target = useRef<ComponentRef<typeof View>>(null);
  const [over, onOver] = useState(false);
  const [glass] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(glass, { toValue: over ? 1 : 0, duration: FADE_MS, useNativeDriver: true }).start();
  }, [glass, over]);
  useFocusEffect(
    useCallback(() => {
      showBars();
      setBlurTarget(target);
    }, []),
  );
  const frame = useMemo(() => ({ top, onOver }), [top]);
  const away = (outputRange: number[]) => barsGone.interpolate({ inputRange: [0, 1], outputRange });
  return (
    <View className="flex-1 bg-bg">
      <BlurTargetView ref={target} style={{ flex: 1 }}>
        <FrameContext value={frame}>{children}</FrameContext>
      </BlurTargetView>
      {/* The system's own icons stay readable over what is read on while the header is gone. */}
      <Animated.View
        pointerEvents="none"
        style={{ height: inset + 8, opacity: glass, backgroundImage: `linear-gradient(to bottom, ${colors.bg} 60%, ${colors.bg}00)` }}
        className="absolute inset-x-0 top-0"
      />
      <Animated.View
        pointerEvents="box-none"
        testID="screen-header"
        style={[styles.header, { height: top, paddingTop: inset, opacity: away([1, 0]), transform: [{ translateY: away([0, -top]) }] }]}
      >
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: glass }]}>
          <Glass target={target} style={{ flex: 1, borderWidth: 0 }} />
        </Animated.View>
        <Animated.View style={[styles.row, { transform: [{ scale: away([1, 0.9]) }] }]}>
          {onBack && <HeaderButton label="Back" icon="arrow-left" onPress={onBack} />}
          {root ? (
            <RootTitle title={title} />
          ) : (
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              className={`flex-1 font-display text-heading text-text ${onBack ? "" : "pl-3"}`}
            >
              {title}
            </Text>
          )}
          {actions}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { position: "absolute", top: 0, left: 0, right: 0 },
  row: { flex: 1, flexDirection: "row", alignItems: "center", paddingHorizontal: 4 },
});
