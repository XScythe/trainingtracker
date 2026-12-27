import { useEffect, useState, type ReactNode } from "react";
import { Animated, StyleSheet, useWindowDimensions, View } from "react-native";
import { isResting, restTimerAt, type Rest } from "../../domain/rest-timer";
import { colors } from "../../theme";
import { useReducedMotion } from "../useReducedMotion";

/** What the player shows: a set under way, the rest, the set to come looked at while the rest runs, or that nothing is left to do. */
export type Mode = "set" | "rest" | "look" | "end";

/** How long one ground takes to give way to the other. */
const SWAP_MS = 500;
/** How long the fill takes to its new height when the rest is made longer or shorter, held or let run on. */
const RISE_MS = 350;
/** A rest that is held stands dimmed. */
const HELD = 0.45;
/** How strong the blue is where the rest has drained away. */
const DRAINED = 0.4;
const EASE_OUT = (t: number) => 1 - (1 - t) ** 3;
const LINEAR = (t: number) => t;

/**
 * The ground of the player, which tells from across the room what is on: green for a set, and for a rest blue, over which a fill drains
 * with it. As a rest ends the blue runs out at the bottom and the green comes up from there; as a set is done the blue comes back.
 */
export function Ground({ mode, rest }: { mode: Mode; rest: Rest | null }) {
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const [green] = useState(() => new Animated.Value(mode === "set" ? 1 : 0));
  const [blue] = useState(() => new Animated.Value(mode === "rest" ? 1 : 0));
  const [level] = useState(() => new Animated.Value(0));
  const shown = mode === "rest" ? rest : null;
  const { startedAt = 0, endsAt = 0, pausedAt } = shown ?? {};
  const held = pausedAt !== undefined;

  useEffect(() => {
    const to = (value: Animated.Value, toValue: number) =>
      Animated.timing(value, { toValue, duration: still ? 0 : SWAP_MS, easing: EASE_OUT, useNativeDriver: true });
    const animation = Animated.parallel([to(green, mode === "set" ? 1 : 0), to(blue, mode === "rest" ? 1 : 0)]);
    animation.start();
    return () => animation.stop();
  }, [green, blue, mode, still]);

  useEffect(() => {
    const fall = (toValue: number, duration: number, easing: (t: number) => number) =>
      Animated.timing(level, { toValue, duration, easing, useNativeDriver: true });
    const now = Date.now();
    const timer = restTimerAt(endsAt === 0 ? null : { startedAt, endsAt, reason: null, ...(held && { pausedAt }) }, now);
    let animation = fall(0, still ? 0 : SWAP_MS, EASE_OUT);
    if (isResting(timer)) {
      const left = endsAt - (held ? pausedAt : now);
      const whole = Math.max(1, endsAt - startedAt);
      const rise = still ? 0 : Math.min(RISE_MS, left);
      animation = held
        ? fall(left / whole, rise, EASE_OUT)
        : Animated.sequence([fall((left - rise) / whole, rise, EASE_OUT), fall(0, left - rise, LINEAR)]);
    }
    animation.start();
    return () => animation.stop();
  }, [level, startedAt, endsAt, pausedAt, held, still]);

  const risen = (value: Animated.Value) => [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }];
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      className="absolute inset-0 overflow-hidden bg-bg"
    >
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.set, transform: risen(green) }]} />
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: colors.rest, opacity: blue.interpolate({ inputRange: [0, 1], outputRange: [0, DRAINED] }) },
        ]}
      />
      <View style={[StyleSheet.absoluteFill, { opacity: held ? HELD : 1 }]}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.rest, transform: risen(level) }]} />
      </View>
    </View>
  );
}

/** What comes in with a new state of the player: it grows into place out of nothing. */
export function Arrival({ children, from = 0.8, style }: { children: ReactNode; from?: number; style?: { flex?: number } }) {
  const still = useReducedMotion();
  const [here] = useState(() => new Animated.Value(0));
  // Once in place it is let go of: drawn again with what is typed, it could otherwise be left a little small.
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (arrived) return undefined;
    const animation = Animated.timing(here, { toValue: 1, duration: still ? 0 : SWAP_MS, easing: EASE_OUT, useNativeDriver: true });
    animation.start(({ finished }) => finished && setArrived(true));
    return () => animation.stop();
  }, [here, still, arrived]);
  if (arrived) return <Animated.View style={[style, { opacity: 1, transform: [{ scale: 1 }] }]}>{children}</Animated.View>;
  const scale = still ? 1 : here.interpolate({ inputRange: [0, 1], outputRange: [from, 1] });
  return <Animated.View style={[style, { opacity: here, transform: [{ scale }] }]}>{children}</Animated.View>;
}
