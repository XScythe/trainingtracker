import { Image, View } from "react-native";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { Icon } from "./ui/Icon";

/** The library's photos are bright gym snapshots: without most of their colour and some of their light they sit in the dark screen. */
const MUTED = [{ grayscale: 0.85 }, { brightness: 0.8 }];
/** Drawn over a photo, for phones before Android 12, which draw no filter. */
const VEIL = `${colors.bg}4D`;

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
          <Image source={source} resizeMode="cover" style={{ width: "100%", height: "100%", filter: MUTED }} />
          <View style={{ backgroundColor: VEIL }} className="absolute inset-0" />
        </>
      )}
    </View>
  );
}

const THUMB_SIZES = { regular: 56, small: 44 };

/** The photo as a small tile beside an Exercise's name. */
export function ExerciseThumb({ exerciseId, size = "regular" }: { exerciseId: string; size?: keyof typeof THUMB_SIZES }) {
  const side = THUMB_SIZES[size];
  return (
    <View style={{ width: side, height: side }} className="overflow-hidden rounded-cell">
      <ExercisePhoto exerciseId={exerciseId} />
    </View>
  );
}
