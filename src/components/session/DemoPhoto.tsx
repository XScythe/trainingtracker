import { Text, View } from "react-native";
import { colors } from "../../theme";
import { ExercisePhoto } from "../ExercisePhoto";
import { Icon } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";

/**
 * An Exercise's photo that opens its demo, filling the box around it, with the sign for that in its corner; `labelled` says it in words
 * too, where the photo is large. Only the photo where there is no demo.
 */
export function DemoPhoto({
  exerciseId,
  name,
  labelled = false,
  onDemo,
}: {
  exerciseId: string;
  name: string;
  labelled?: boolean;
  onDemo: (() => void) | null;
}) {
  if (!onDemo) return <ExercisePhoto exerciseId={exerciseId} iconSize={labelled ? 72 : 24} />;
  return (
    <PressArea testID="open-demo" accessibilityLabel={`How to do ${name}`} onPress={onDemo} className="absolute inset-0">
      <ExercisePhoto exerciseId={exerciseId} iconSize={labelled ? 72 : 24} />
      {labelled ? (
        // Right of the middle, clear of the buttons above it and of the name below.
        <View className="absolute bottom-14 right-4 flex-row items-center gap-1.5 rounded-full bg-bg/70 py-1.5 pl-2 pr-3">
          <Icon name="play-circle-outline" size={20} />
          <Text className="font-strong text-caption text-text">How to</Text>
        </View>
      ) : (
        <View className="absolute bottom-1 right-1 rounded-full bg-bg/70 p-0.5">
          <Icon name="play-circle-outline" size={18} color={colors.text} />
        </View>
      )}
    </PressArea>
  );
}
