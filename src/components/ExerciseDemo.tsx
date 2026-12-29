import { useEffect, useState } from "react";
import { Animated, Image, StyleSheet, useWindowDimensions, View, type ImageSourcePropType } from "react-native";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { DemoFullScreen, POSITIONS, PositionLabel, SHAPE } from "./DemoFullScreen";
import { Icon, type IconName } from "./ui/Icon";
import { PressArea } from "./ui/PressArea";
import { useReducedMotion } from "./useReducedMotion";
import { useSwipe } from "./useSwipe";

const HOLD_MS = 1600;
const FADE_MS = 350;
/** From this width on, in dp, both photos are large enough side by side. */
const BESIDE_FROM = 600;
/** Under the bars and the sign at the photo's bottom; two stops, as every gradient over a photo. */
const FADE = `linear-gradient(to top, ${colors.bg}, ${colors.bg}00)`;

const Photo = ({ source, cover = false }: { source: ImageSourcePropType; cover?: boolean }) => (
  <Image source={source} resizeMode={cover ? "cover" : "contain"} style={{ width: "100%", height: "100%" }} />
);

/** What a press on the photo does, drawn small on it. */
const Sign = ({ icon }: { icon: IconName }) => (
  <View className="h-9 w-9 items-center justify-center rounded-full bg-bg/70">
    <Icon name={icon} size={20} />
  </View>
);

/** A photo that stands still: a press shows it full screen. */
function StillPhoto({ source, label, onOpen }: { source: ImageSourcePropType; label: string; onOpen: () => void }) {
  return (
    <PressArea accessibilityLabel={label} accessibilityHint="Full screen" className="absolute inset-0" onPress={onOpen}>
      <Photo source={source} cover />
      <View className="absolute bottom-2 right-2">
        <Sign icon="arrow-expand" />
      </View>
    </PressArea>
  );
}

/** Both photos at once, each with its label: nothing moves. */
function SideBySide({ sources, onOpen }: { sources: readonly ImageSourcePropType[]; onOpen: (position: number) => void }) {
  return (
    <View testID="exercise-demo" className="flex-row gap-2">
      {sources.map((source, i) => (
        <View key={POSITIONS[i]} style={{ aspectRatio: 1 }} className="flex-1 overflow-hidden rounded-card bg-surface-raised">
          <StillPhoto source={source} label={`Demo, ${POSITIONS[i]}`} onOpen={() => onOpen(i)} />
          <PositionLabel position={POSITIONS[i]!} />
        </View>
      ))}
    </View>
  );
}

/** One photo giving way to the other and back, until it is held. */
function Playing({ sources, onOpen }: { sources: readonly ImageSourcePropType[]; onOpen: (position: number) => void }) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [end] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!playing) return;
    // oxlint-disable-next-line no-restricted-globals -- the photos take turns for as long as the demo plays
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

  const swipe = useSwipe((next) => hold(next ? 1 : 0));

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
      <View className="absolute right-0 top-0">
        <PressArea
          accessibilityLabel="Demo full screen"
          className="w-12 items-center justify-center"
          onPress={() => {
            hold(at);
            onOpen(at);
          }}
        >
          <Sign icon="arrow-expand" />
        </PressArea>
      </View>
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
        <View pointerEvents="none" className="mb-2">
          <Sign icon={playing ? "pause" : "play"} />
        </View>
      </View>
    </View>
  );
}

/**
 * How an Exercise is done, by its photos: the start and the end of the movement fading into each other, each labelled. A press holds
 * it, a swipe or a press on a bar shows one of them. Where the phone removes animations, or there is room, both stand side by side.
 * One photo is only shown, and an Exercise without any has none. Each photo opens full screen.
 */
export function ExerciseDemo({ exerciseId }: { exerciseId: string }) {
  const sources = useAppData().getExerciseImages(exerciseId).slice(0, POSITIONS.length);
  const still = useReducedMotion();
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState<number | null>(null);
  const [only] = sources;
  if (only === undefined) return null;
  return (
    <>
      {sources.length === 1 ? (
        <View testID="exercise-demo" style={{ aspectRatio: SHAPE }} className="overflow-hidden rounded-card bg-surface-raised">
          <StillPhoto source={only} label="Demo" onOpen={() => setOpen(0)} />
        </View>
      ) : still || width >= BESIDE_FROM ? (
        <SideBySide sources={sources} onOpen={setOpen} />
      ) : (
        <Playing key={exerciseId} sources={sources} onOpen={setOpen} />
      )}
      {open !== null && <DemoFullScreen sources={sources} first={open} onClose={() => setOpen(null)} />}
    </>
  );
}
