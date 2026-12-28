import type { ReactNode } from "react";
import { View } from "react-native";
import { colors } from "../../theme";
import { ExercisePhoto } from "../ExercisePhoto";
import { Icon } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";

/**
 * An Exercise's photo that opens its demo, filling the box around it, with the sign for that in its corner, larger where the photo
 * is `large`. Only the photo where there is no demo. `shade` goes over the photo and under the sign.
 */
export function DemoPhoto({
  exerciseId,
  name,
  large = false,
  shade,
  onDemo,
}: {
  exerciseId: string;
  name: string;
  large?: boolean;
  shade?: ReactNode;
  onDemo: (() => void) | null;
}) {
  const photo = (
    <>
      <ExercisePhoto exerciseId={exerciseId} iconSize={large ? 72 : 24} />
      {shade}
    </>
  );
  if (!onDemo) return photo;
  return (
    <PressArea testID="open-demo" accessibilityLabel={`How to do ${name}`} onPress={onDemo} className="absolute inset-0">
      {photo}
      {large ? (
        // Right of the middle, clear of the buttons above it and of the name below.
        <View className="absolute bottom-14 right-4 rounded-full bg-bg/70 p-1.5">
          <Icon name="play-circle-outline" size={32} />
        </View>
      ) : (
        <View className="absolute bottom-1 right-1 rounded-full bg-bg/70 p-0.5">
          <Icon name="play-circle-outline" size={18} color={colors.text} />
        </View>
      )}
    </PressArea>
  );
}
