import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors } from "../../theme";
import { useKeyboardHeight } from "../useKeyboardHeight";

/**
 * A screen's root: dark background, and the footer (the primary action) pinned at the bottom, in thumb reach.
 * `header` stays above what scrolls, while the keyboard leaves room for it. `scroll={false}` for content that scrolls itself; `topInset` when there is no navigation header.
 *
 * Android draws the keyboard over the app without resizing it, so the screen ends above the open keyboard: the footer
 * stays in reach and what scrolls can be scrolled above it.
 */
export function Screen({
  children,
  header,
  footer,
  scroll = true,
  topInset = false,
}: {
  children: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
  topInset?: boolean;
}) {
  const keyboardHeight = useKeyboardHeight();
  return (
    <SafeAreaView
      testID="screen"
      edges={topInset ? ["top", "right", "bottom", "left"] : ["right", "bottom", "left"]}
      // The safe area adds its bottom inset to the padding; the keyboard's height is measured from above that inset.
      style={{ flex: 1, backgroundColor: colors.bg, paddingBottom: keyboardHeight }}
    >
      {keyboardHeight === 0 && header}
      {scroll ? (
        <ScrollView testID="screen-body" className="flex-1" contentContainerClassName="gap-4 p-4" keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View testID="screen-body" className="flex-1 gap-4 p-4">
          {children}
        </View>
      )}
      {footer && (
        <View testID="screen-footer" className="gap-2 px-4 pb-3 pt-2">
          {footer}
        </View>
      )}
    </SafeAreaView>
  );
}
