import { useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, SHEET_RADIUS } from "../../theme";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { Button } from "./Button";
import { GLASS_EDGE } from "./glassEdge";
import { SectionHeader } from "./SectionHeader";

/** A large button with the space above it, in dp. */
const FOOTER_HEIGHT = 68;

/**
 * A sheet from the bottom of the screen, for a choice with more than three options or a few fields. Android back or a tap
 * above it closes it. What it holds scrolls when it is taller than the room above the open keyboard.
 *
 * `unsaved` says it holds a draft: Android back and a tap above then keep the sheet and what was typed, and offer
 * "Discard changes", which alone calls `onClose` without saving. `footer` holds the button that confirms: it stays in sight, however
 * much there is to scroll.
 */
export function BottomSheet({
  title,
  onClose,
  unsaved = false,
  action,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  unsaved?: boolean;
  /** Round buttons beside the title, for what is done to the whole of what the sheet is about. */
  action?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const keyboardHeight = useKeyboardHeight();
  const { height } = useWindowDimensions();
  const [asked, setAsked] = useState(false);
  // A draft taken back asks nothing, and the next one is not asked about until a dismissal.
  if (asked && !unsaved) setAsked(false);
  const dismiss = () => (unsaved ? setAsked(true) : onClose());
  return (
    <Modal testID="bottom-sheet" transparent visible animationType="fade" onRequestClose={dismiss}>
      <View className="flex-1 justify-end">
        {/* Behind the sheet, dimming the screen: a tap anywhere else closes it. */}
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={dismiss} className="absolute inset-0 bg-bg/70" />
        <SafeAreaView
          edges={["right", "bottom", "left"]}
          style={{
            ...GLASS_EDGE,
            borderBottomWidth: 0,
            backgroundColor: colors.surface,
            marginBottom: keyboardHeight,
            borderTopLeftRadius: SHEET_RADIUS,
            borderTopRightRadius: SHEET_RADIUS,
          }}
        >
          <View className="gap-2 px-5 pb-4 pt-3">
            <View className="mb-2 h-1 w-9 self-center rounded-full bg-border" />
            <SectionHeader title={title} action={action} />
            {/* Above what scrolls, so it is seen however far that is scrolled. */}
            {asked && unsaved && (
              <View accessibilityLiveRegion="polite" className="flex-row items-center justify-between gap-2">
                <Text className="flex-1 font-body text-body text-text">Unsaved changes.</Text>
                <Button variant="danger" label="Discard changes" onPress={onClose} />
              </View>
            )}
            <ScrollView
              style={{ maxHeight: Math.max(160, height * 0.8 - keyboardHeight - 112 - (footer ? FOOTER_HEIGHT : 0)) }}
              contentContainerClassName="gap-2"
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
            {footer && <View className="gap-2 pt-1">{footer}</View>}
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
