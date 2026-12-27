import { useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { colors } from "../../theme";

/** How far the last Chip in sight fades out, in dp, which says that there are more. */
const FADE = 32;

/**
 * Chips on one line, however many there are: it scrolls sideways to both edges of the screen, and fades out where more follow. Chips
 * that all show at once, such as a form's, wrap instead.
 */
export function ChipRow({
  children,
  label,
  choice = "one",
}: {
  children: ReactNode;
  /** What is chosen here, for a screen reader. */
  label?: string;
  /** `any` for Chips that are checkboxes. */
  choice?: "one" | "any";
}) {
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const [x, setX] = useState(0);
  const more = x + box < content - 1;
  return (
    <View className="-mx-4">
      <ScrollView
        horizontal
        accessibilityRole={choice === "one" ? "radiogroup" : undefined}
        accessibilityLabel={label}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={64}
        onLayout={({ nativeEvent }) => setBox(nativeEvent.layout.width)}
        onContentSizeChange={(width) => setContent(width)}
        onScroll={({ nativeEvent }) => setX(nativeEvent.contentOffset.x)}
        contentContainerClassName="gap-2 px-4"
      >
        {children}
      </ScrollView>
      {more && (
        <View
          testID="more-chips"
          pointerEvents="none"
          style={{ width: FADE, backgroundImage: `linear-gradient(to right, ${colors.bg}00, ${colors.bg})` }}
          className="absolute inset-y-0 right-0"
        />
      )}
    </View>
  );
}
