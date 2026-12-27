import { useState } from "react";
import { Image, Modal, Text, useWindowDimensions, View, type ImageSourcePropType } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PressArea } from "./ui/PressArea";
import { RoundButton } from "./ui/RoundButton";
import { useSwipe } from "./useSwipe";

/** The library's two photos of an Exercise, in its order. */
export const POSITIONS = ["1 Start", "2 End"] as const;
/** The shape of nearly every photo of the library, as width over height. */
export const SHAPE = 1.5;

/** Which photo this is, in its corner. */
export function PositionLabel({ position }: { position: string }) {
  return (
    <View pointerEvents="none" className="absolute left-2 top-2 rounded-lg bg-bg/70 px-2 py-0.5">
      <Text className="font-strong text-body text-text">{position}</Text>
    </View>
  );
}

/**
 * The photos of a demo as large as the screen lets them be, one at a time: a tap or a swipe goes to the other. The app stays upright,
 * so a button turns the photo on its side, where it is twice the size on a phone that is turned with it.
 */
export function DemoFullScreen({
  sources,
  first,
  onClose,
}: {
  sources: readonly ImageSourcePropType[];
  /** The one it opens on. */
  first: number;
  onClose: () => void;
}) {
  const window = useWindowDimensions();
  const [room, setRoom] = useState({ width: window.width, height: window.height });
  const [at, setAt] = useState(first);
  const [turned, setTurned] = useState(false);
  const swipe = useSwipe((next) => setAt(next ? sources.length - 1 : 0), turned);
  const two = sources.length > 1;

  const [across, down] = turned ? [room.height, room.width] : [room.width, room.height];
  const width = Math.min(across, down * SHAPE);
  const label = two ? `Full screen demo, ${POSITIONS[at]!}` : "Full screen demo";
  return (
    <Modal testID="demo-full-screen" visible animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 bg-bg">
        <View
          testID="demo-room"
          className="flex-1 items-center justify-center overflow-hidden"
          onLayout={({ nativeEvent }) => setRoom({ width: nativeEvent.layout.width, height: nativeEvent.layout.height })}
        >
          <View
            testID="demo-photo"
            style={{ width, height: width / SHAPE, transform: [{ rotate: turned ? "90deg" : "0deg" }] }}
            {...(two && swipe)}
          >
            <PressArea
              accessibilityLabel={label}
              {...(two && { accessibilityHint: `Shows ${POSITIONS[1 - at]!}`, onPress: () => setAt(1 - at) })}
              className="absolute inset-0"
            >
              <Image source={sources[at]} resizeMode="contain" style={{ width: "100%", height: "100%" }} />
            </PressArea>
            {two && <PositionLabel position={POSITIONS[at]!} />}
          </View>
        </View>
        <SafeAreaView edges={["bottom"]}>
          <View className="flex-row items-center gap-4 p-4">
            <RoundButton
              look="plain"
              icon={turned ? "phone-rotate-portrait" : "phone-rotate-landscape"}
              accessibilityLabel={turned ? "Turn photo upright" : "Turn photo on its side"}
              onPress={() => setTurned(!turned)}
            />
            <View className="flex-1 flex-row justify-center gap-2">
              {two &&
                POSITIONS.map((position, i) => (
                  <View key={position} className={`h-1.5 w-8 rounded-full ${i === at ? "bg-chosen" : "bg-text/30"}`} />
                ))}
            </View>
            <RoundButton look="plain" icon="close" accessibilityLabel="Close full screen" onPress={onClose} />
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
