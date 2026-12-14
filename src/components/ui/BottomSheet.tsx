import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { TOUCH_TARGET } from "../../theme";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { SectionHeader } from "./SectionHeader";

/**
 * What opens over a screen from the bottom: the choices of one thing, named by `title`. The back button and a tap above it
 * close it, and it stands above the open keyboard. Mount it only while it is open.
 */
export function BottomSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const keyboardHeight = useKeyboardHeight();
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end" style={{ paddingBottom: keyboardHeight }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close sheet" onPress={onClose} className="flex-1 bg-bg opacity-60" />
        <SafeAreaView edges={["bottom"]} style={{ maxHeight: "85%" }}>
          <ScrollView
            className="grow-0 rounded-t-card border-t border-border bg-surface"
            contentContainerClassName="gap-3 p-4"
            keyboardShouldPersistTaps="handled"
          >
            <SectionHeader title={title} />
            {children}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

/**
 * One action of a menu sheet: a plain row. `name` completes its accessible name; `destructive` paints it `danger`, and it
 * goes last.
 */
export function SheetItem({
  label,
  name,
  destructive = false,
  disabled = false,
  onPress,
}: {
  label: string;
  name: string;
  destructive?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${name}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET }}
      className="justify-center rounded-card active:opacity-80"
    >
      <Text className={`font-strong text-body ${disabled ? "text-text-muted" : destructive ? "text-danger" : "text-text"}`}>{label}</Text>
    </Pressable>
  );
}
