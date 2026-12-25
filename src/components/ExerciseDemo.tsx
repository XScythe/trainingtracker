import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Image,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type ImageSourcePropType,
} from "react-native";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { Icon } from "./ui/Icon";
import { PressArea } from "./ui/PressArea";
import { useReducedMotion } from "./useReducedMotion";

/** The library's two photos of an Exercise, in its order. */
const POSITIONS = ["1 Start", "2 End"] as const;
/** The shape of nearly every photo of the library, as width over height. */
const SHAPE = 1.5;
const HOLD_MS = 1600;
const FADE_MS = 350;
/** From this width on, in dp, both photos are large enough side by side. */
const BESIDE_FROM = 600;
/** How far a finger goes across before it is a swipe and no longer a tap or a scroll, in dp. */
const SWIPE = 24;
/** Under the bars and the sign at the photo's bottom; two stops, as every gradient over a photo. */
const FADE = `linear-gradient(to top, ${colors.bg}, ${colors.bg}00)`;

function PositionLabel({ position }: { position: string }) {
  return (
    <View pointerEvents="none" className="absolute left-2 top-2 rounded-lg bg-bg/70 px-2 py-0.5">
      <Text className="font-strong text-body text-text">{position}</Text>
    </View>
  );
}

const Photo = ({ source, cover = false }: { source: ImageSourcePropType; cover?: boolean }) => (
  <Image source={source} resizeMode={cover ? "cover" : "contain"} style={{ width: "100%", height: "100%" }} />
);

/** Both photos at once, each with its label: nothing moves, so nothing is pressed. */
function SideBySide({ sources }: { sources: readonly ImageSourcePropType[] }) {
  return (
    <View testID="exercise-demo" className="flex-row gap-2">
      {sources.map((source, i) => (
        <View
          key={POSITIONS[i]}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Demo, ${POSITIONS[i]}`}
          style={{ aspectRatio: 1 }}
          className="flex-1 overflow-hidden rounded-card bg-surface-raised"
        >
          <Photo source={source} cover />
          <PositionLabel position={POSITIONS[i]!} />
        </View>
      ))}
    </View>
  );
}

/** One photo giving way to the other and back, until it is held. */
function Playing({ sources }: { sources: readonly ImageSourcePropType[] }) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [end] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setAt((shown) => 1 - shown), HOLD_MS);
    return () => clearInterval(timer);
  }, [playing]);
  useEffect(() => {
    const fade = Animated.timing(end, { toValue: at, duration: FADE_MS, useNativeDriver: true });
    fade.start();
    return () => fade.stop();
  }, [end, at]);
  const hold = (position: number) => {
    setPlaying(false);
    setAt(position);
  };

  const from = useRef({ x: 0, y: 0 });
  const swipe = {
    onStartShouldSetResponderCapture: ({ nativeEvent }: GestureResponderEvent) => {
      from.current = { x: nativeEvent.pageX, y: nativeEvent.pageY };
      return false;
    },
    onMoveShouldSetResponderCapture: ({ nativeEvent }: GestureResponderEvent) => {
      const across = Math.abs(nativeEvent.pageX - from.current.x);
      return across > SWIPE && across > Math.abs(nativeEvent.pageY - from.current.y) * 1.5;
    },
    onResponderRelease: ({ nativeEvent }: GestureResponderEvent) => hold(nativeEvent.pageX < from.current.x ? 1 : 0),
  };

  return (
    <View testID="exercise-demo" style={{ aspectRatio: SHAPE }} className="overflow-hidden rounded-card bg-surface-raised" {...swipe}>
      <PressArea
        accessibilityLabel={playing ? "Pause demo" : "Play demo"}
        className="absolute inset-0"
        onPress={() => setPlaying(!playing)}
      >
        <View style={StyleSheet.absoluteFill}>
          <Photo source={sources[0]!} />
        </View>
        {/* On a ground of its own, so that a photo of another shape never shows from behind it. */}
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: end, backgroundColor: colors["surface-raised"] }]}>
          <Photo source={sources[1]!} />
        </Animated.View>
      </PressArea>
      <PositionLabel position={POSITIONS[at]!} />
      <View pointerEvents="none" style={{ backgroundImage: FADE }} className="absolute inset-x-0 bottom-0 h-14" />
      <View pointerEvents="box-none" className="absolute inset-x-0 bottom-0 flex-row items-end gap-2 pl-3 pr-2">
        {POSITIONS.map((position, i) => (
          <PressArea
            key={position}
            accessibilityLabel={`Show ${position}`}
            selected={i === at}
            className="flex-1 justify-end pb-4"
            onPress={() => hold(i)}
          >
            <View className={`h-1.5 rounded-full ${i === at ? "bg-chosen" : "bg-text/30"}`} />
          </PressArea>
        ))}
        <View pointerEvents="none" className="mb-2 h-9 w-9 items-center justify-center rounded-full bg-bg/70">
          <Icon name={playing ? "pause" : "play"} size={22} />
        </View>
      </View>
    </View>
  );
}

/**
 * How an Exercise is done, by its photos: the start and the end of the movement fading into each other, each labelled. A press holds
 * it, a swipe or a press on a bar shows one of them. Where the phone removes animations, or there is room, both stand side by side.
 * One photo is only shown, and an Exercise without any has none.
 */
export function ExerciseDemo({ exerciseId }: { exerciseId: string }) {
  const sources = useAppData().getExerciseImages(exerciseId).slice(0, POSITIONS.length);
  const still = useReducedMotion();
  const { width } = useWindowDimensions();
  const [only] = sources;
  if (only === undefined) return null;
  if (sources.length === 1)
    return (
      <View
        testID="exercise-demo"
        accessible
        accessibilityRole="image"
        accessibilityLabel="Demo"
        style={{ aspectRatio: SHAPE }}
        className="overflow-hidden rounded-card bg-surface-raised"
      >
        <Photo source={only} />
      </View>
    );
  return still || width >= BESIDE_FROM ? <SideBySide sources={sources} /> : <Playing key={exerciseId} sources={sources} />;
}
