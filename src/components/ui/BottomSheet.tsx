import type { ReactNode } from "react";
import { Modal, Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors } from "../../theme";
import { SectionHeader } from "./SectionHeader";

/** A sheet from the bottom of the screen, for a choice with more than three options. Android back or a tap above it closes it. */
export function BottomSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal testID="bottom-sheet" transparent visible animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        {/* Behind the sheet: a tap anywhere else closes it. */}
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="absolute inset-0" />
        <SafeAreaView edges={["right", "bottom", "left"]} style={{ backgroundColor: colors.surface }}>
          <View className="gap-2 border-t border-border p-4">
            <SectionHeader title={title} />
            {children}
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
