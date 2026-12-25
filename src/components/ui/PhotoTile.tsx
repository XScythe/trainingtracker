import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { colors } from "../../theme";
import { Icon } from "./Icon";

/** The height of the photo, in dp; the tile is as wide as what holds it. */
const PHOTO_HEIGHT = 64;

/**
 * A choice known by its photo, with its name under it: any number of them, each on or off. A chosen one has a ring in `chosen` and a
 * tick. `photo` fills the box it is given, as an `ExercisePhoto` does. `accessibilityLabel` gives the name its meaning, e.g. "Muscle chest".
 */
export function PhotoTile({
  label,
  accessibilityLabel,
  photo,
  selected,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  photo: ReactNode;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      className="gap-1 active:opacity-80"
    >
      <View style={{ height: PHOTO_HEIGHT }} className="overflow-hidden rounded-cell bg-surface-raised">
        {photo}
        {selected && (
          <View className="absolute inset-0 rounded-cell border-4 border-chosen">
            <View className="absolute -right-1 -top-1 h-6 w-6 items-center justify-center rounded-bl-lg bg-chosen">
              <Icon name="check" size={18} color={colors["on-chosen"]} />
            </View>
          </View>
        )}
      </View>
      {/* One short name to a tile: it shrinks to it rather than break. */}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.15}
        className={`text-center text-caption text-text ${selected ? "font-strong" : "font-body"}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
