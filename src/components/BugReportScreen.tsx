import * as Application from "expo-application";
import { useRef, useState } from "react";
import { Image, Linking, Platform, Text, useWindowDimensions, View } from "react-native";
import type { AppDataApi } from "../data/api";
import { issueFor, redactAppState } from "../domain/bug-report";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { recentErrors } from "./errorLog";
import { getReportSubject } from "./reportSubject";
import { savePicture, savesToGallery } from "./savePicture";
import { BottomSheet } from "./ui/BottomSheet";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Icon } from "./ui/Icon";
import { PressArea } from "./ui/PressArea";
import { RoundButton } from "./ui/RoundButton";
import { Screen } from "./ui/Screen";
import { SwitchRow } from "./ui/SwitchRow";
import { TextField } from "./ui/TextField";

/** A database that would not open or update is itself a thing to report, so what cannot be read is left unknown. */
function readFacts(api: AppDataApi) {
  try {
    return api.getBugReportFacts();
  } catch {
    return { schemaVersion: null, rowCounts: null, sessionInProgress: null };
  }
}

/** The screenshot beside the words about it, in dp: enough to tell which screen it is of. */
const THUMB = { width: 72, height: 144 };

/** Writes a bug report into a new GitHub issue, which the user sends from the browser: the app holds no token. */
export function BugReportScreen() {
  const api = useAppData();
  const { height } = useWindowDimensions();
  // Read once, so that what is previewed is what is sent.
  const [{ screenshot, appState }] = useState(() => {
    const subject = getReportSubject();
    return {
      screenshot: subject.screenshot,
      appState: redactAppState({
        ...readFacts(api),
        appVersion: Application.nativeApplicationVersion ?? "unknown",
        build: Application.nativeBuildVersion ?? "unknown",
        platform: Platform.OS,
        osVersion: String(Platform.Version),
        route: subject.route,
        errors: recentErrors(),
      }),
    };
  });
  const [description, setDescription] = useState("");
  const [withScreenshot, setWithScreenshot] = useState(screenshot !== null);
  const [withAppState, setWithAppState] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  const [looking, setLooking] = useState(false);
  const [failure, setFailure] = useState("");
  const [opening, setOpening] = useState(false);
  // Opened a second time, the issue has the same picture to attach: it is in the gallery once.
  const saved = useRef(false);
  const issue = issueFor({ description, screenshot: withScreenshot, appState: withAppState ? appState : null });

  const open = async () => {
    if (!description.trim()) {
      setMissing(true);
      return;
    }
    setFailure("");
    setOpening(true);
    try {
      if (withScreenshot && screenshot && !saved.current) {
        try {
          await savePicture(screenshot, `trainingtracker-bug-report-${Date.now()}.png`);
          saved.current = true;
        } catch {
          setFailure("The screenshot was not saved. Try again, or leave it out.");
          return;
        }
      }
      await Linking.openURL(issue.url).catch(() => setFailure("Could not open the browser."));
    } finally {
      setOpening(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          {failure !== "" && <Text className="font-body text-body text-danger">{failure}</Text>}
          <Button variant="primary" size="large" icon="github" label="Open GitHub issue" disabled={opening} onPress={() => void open()} />
        </>
      }
    >
      <TextField
        testID="bug-description"
        label="What went wrong?"
        multiline
        tall
        autoFocus
        textAlignVertical="top"
        value={description}
        error={missing && !description.trim() ? "Say what went wrong." : undefined}
        onChangeText={setDescription}
      />
      {screenshot === null ? (
        <Text className="font-body text-body text-text-muted">No screenshot could be taken.</Text>
      ) : withScreenshot ? (
        <View className="flex-row items-center gap-3">
          <PressArea
            accessibilityLabel="Screenshot of the screen being reported"
            accessibilityHint="Shows it whole"
            onPress={() => setLooking(true)}
          >
            <Image testID="report-screenshot" source={{ uri: screenshot }} resizeMode="cover" style={THUMB} className="rounded-cell" />
            <View className="absolute bottom-1 right-1 rounded-full bg-bg/70 p-1">
              <Icon name="magnify-plus-outline" size={16} />
            </View>
          </PressArea>
          <View className="flex-1 gap-1">
            <Text className="font-strong text-body text-text">Screenshot attached</Text>
            <Text className="font-body text-caption text-text-muted">
              {savesToGallery()
                ? "It is saved as the newest picture in your gallery. Add it on GitHub with the paperclip."
                : "You choose the folder it is saved in. Add it on GitHub with the paperclip."}
            </Text>
          </View>
          <RoundButton look="plain" icon="close" accessibilityLabel="Leave out the screenshot" onPress={() => setWithScreenshot(false)} />
        </View>
      ) : (
        <Button icon="image-plus" label="Attach the screenshot" onPress={() => setWithScreenshot(true)} />
      )}
      {looking && screenshot && (
        <BottomSheet title="Screenshot" onClose={() => setLooking(false)}>
          <Image
            accessible
            accessibilityLabel="The whole screenshot"
            source={{ uri: screenshot }}
            resizeMode="contain"
            style={{ height: height * 0.6 }}
            className="w-full"
          />
        </BottomSheet>
      )}
      <Text className="font-body text-caption text-text-muted">Issues are public: send nothing private.</Text>
      <PressArea
        accessibilityLabel="What will be sent"
        expanded={detailsOpen}
        className="flex-row items-center justify-between"
        onPress={() => setDetailsOpen(!detailsOpen)}
      >
        <Text className="font-strong text-body text-text">What will be sent</Text>
        <Icon name={detailsOpen ? "chevron-up" : "chevron-down"} color={colors["text-muted"]} />
      </PressArea>
      {detailsOpen && (
        <Card>
          <SwitchRow label="Include app state" value={withAppState} onValueChange={setWithAppState} />
          <Text className="font-strong text-body text-text">{issue.title || "No title yet"}</Text>
          <Text testID="issue-preview" selectable className="font-body text-caption text-text">
            {issue.body}
          </Text>
        </Card>
      )}
    </Screen>
  );
}
