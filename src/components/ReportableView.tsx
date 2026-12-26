import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { BackHandler, Modal, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";
import { colors } from "../theme";
import { BugReportScreen } from "./BugReportScreen";
import { pictureFrom, setReportSubject } from "./reportSubject";
import { HeaderButton } from "./ui/HeaderButton";
import { HeaderMenu } from "./ui/HeaderMenu";
import { Unframed } from "./ui/ScreenFrame";

/**
 * For what the navigation header and its menu do not cover (a first-run step, a full-screen sheet, a database that would
 * not update): a bar with the same menu over `children`. The report opens over them, so closing it returns to them as
 * they were. `source` names the state in the report, as a route's segments do. With `onBack` the bar and the phone's Back lead to the
 * step before.
 */
export function ReportableView({
  source,
  onBack = null,
  children,
}: {
  source: readonly string[];
  onBack?: (() => void) | null;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!onBack) return undefined;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);
  const view = useRef<ComponentRef<typeof View>>(null);
  const [reporting, setReporting] = useState(false);
  const close = () => setReporting(false);

  const picture = useRef<Promise<string | null> | null>(null);
  /** Before the menu opens over it. This view, not the screen: a sheet is a window of its own, which a capture of the screen misses. */
  const look = () => (picture.current = pictureFrom(captureRef(view, { format: "png", result: "tmpfile" })));
  const report = async () => {
    setReportSubject({ route: { segments: source, paramNames: [] }, screenshot: await (picture.current ?? look()) });
    setReporting(true);
  };

  return (
    <Unframed>
      <View ref={view} testID="reportable-view" collapsable={false} className="flex-1 bg-bg">
        {/* In the light the Screen below begins with, so that no edge shows between them. */}
        <SafeAreaView edges={["top", "right", "left"]} style={{ backgroundColor: colors.tonal }}>
          <View className="flex-row justify-between px-1">
            {onBack ? <HeaderButton icon="arrow-left" label="Back" onPress={onBack} /> : <View />}
            <HeaderMenu before={look} items={[{ label: "Report a bug", icon: "bug-outline", onPress: () => void report() }]} />
          </View>
        </SafeAreaView>
        {children}
      </View>
      {reporting && (
        <Modal visible animationType="slide" onRequestClose={close}>
          <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.tonal }}>
            <View className="flex-row items-center px-1">
              <HeaderButton icon="close" label="Close report" onPress={close} />
              <Text accessibilityRole="header" className="flex-1 font-display text-heading text-text">
                Report a bug
              </Text>
            </View>
            <BugReportScreen />
          </SafeAreaView>
        </Modal>
      )}
    </Unframed>
  );
}
