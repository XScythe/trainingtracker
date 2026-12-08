import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors } from "../../theme";

/**
 * A screen's root: dark background, and the footer (the primary action) pinned at the bottom, in thumb reach.
 * `scroll={false}` for content that scrolls itself; `topInset` when there is no navigation header.
 */
export function Screen({
  children,
  footer,
  scroll = true,
  topInset = false,
}: {
  children: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
  topInset?: boolean;
}) {
  return (
    <SafeAreaView
      edges={topInset ? ["top", "right", "bottom", "left"] : ["right", "bottom", "left"]}
      style={{ flex: 1, backgroundColor: colors.bg }}
    >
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
        <View testID="screen-footer" className="gap-2 px-4 pb-4 pt-2">
          {footer}
        </View>
      )}
    </SafeAreaView>
  );
}
