import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors } from "../../theme";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { SectionHeader } from "./SectionHeader";

/**
 * A sheet from the bottom of the screen, for a choice with more than three options or a few fields. Android back or a tap
 * above it closes it. What it holds scrolls when it is taller than the room above the open keyboard.
 */
export function BottomSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const keyboardHeight = useKeyboardHeight();
  const { height } = useWindowDimensions();
  return (
    <Modal testID="bottom-sheet" transparent visible animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        {/* Behind the sheet: a tap anywhere else closes it. */}
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="absolute inset-0" />
        <SafeAreaView
          testID="bottom-sheet-body"
          edges={["right", "bottom", "left"]}
          style={{ backgroundColor: colors.surface, marginBottom: keyboardHeight }}
        >
          <View className="gap-2 border-t border-border p-4">
            <SectionHeader title={title} />
            <ScrollView
              style={{ maxHeight: Math.max(160, height * 0.8 - keyboardHeight - 96) }}
              contentContainerClassName="gap-2"
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
