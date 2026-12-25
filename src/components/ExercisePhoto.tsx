import { Image, View } from "react-native";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { Icon } from "./ui/Icon";

/**
 * Drawn over a photo: the library's are bright gym snapshots, and sit in the dark screen with much of their light and colour taken
 * away. A layer and no `filter`, which draws every photo a second time and costs a long list its frames.
 */
const VEIL = `${colors.bg}80`;

/**
 * An Exercise by its photo, muted to the app's colours, filling the box around it; an Exercise without one shows a barbell. It is
 * recognised at a glance and says nothing the name beside it does not, so a screen reader passes it by.
 */
export function ExercisePhoto({ exerciseId, iconSize = 24 }: { exerciseId: string; iconSize?: number }) {
  const [source] = useAppData().getExerciseImages(exerciseId);
  return (
    <View
      testID="exercise-photo"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      className="absolute inset-0 items-center justify-center bg-surface-raised"
    >
      {source === undefined ? (
        <Icon name="dumbbell" size={iconSize} color={colors["text-muted"]} />
      ) : (
        <>
          <Image source={source} resizeMode="cover" style={{ width: "100%", height: "100%" }} />
          <View style={{ backgroundColor: VEIL }} className="absolute inset-0" />
        </>
      )}
    </View>
  );
}

const THUMB_SIZES = { regular: 56, small: 44, tiny: 24 };

/** The photo as a small tile beside an Exercise's name. */
export function ExerciseThumb({ exerciseId, size = "regular" }: { exerciseId: string; size?: keyof typeof THUMB_SIZES }) {
  const side = THUMB_SIZES[size];
  return (
    <View style={{ width: side, height: side }} className={`overflow-hidden ${size === "tiny" ? "rounded-md" : "rounded-cell"}`}>
      <ExercisePhoto exerciseId={exerciseId} iconSize={Math.min(24, side * 0.6)} />
    </View>
  );
}
