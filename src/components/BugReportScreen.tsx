import * as Application from "expo-application";
import { File, Paths } from "expo-file-system";
import { shareAsync } from "expo-sharing";
import { useState } from "react";
import { Image, Linking, Platform, Text, View } from "react-native";
import { issueFor, redactAppState } from "../domain/bug-report";
import { useAppData } from "./AppDataProvider";
import { recentErrors } from "./errorLog";
import { getReportSubject } from "./reportSubject";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { TextField } from "./ui/TextField";

/** Keeps the screenshot on the device, replacing the last report's, and offers it to the share sheet. */
async function shareScreenshot(captured: string): Promise<void> {
  const saved = new File(Paths.document, "trainingtracker-bug-report.png");
  await new File(captured).copy(saved, { overwrite: true });
  await shareAsync(saved.uri, { mimeType: "image/png", dialogTitle: "Save the screenshot, then attach it to the issue" });
}

/** Writes a bug report into a new GitHub issue, which the user sends from the browser: the app holds no token. */
export function BugReportScreen() {
  const api = useAppData();
  // Read once, so that what is previewed is what is sent.
  const [{ screenshot, appState }] = useState(() => {
    const subject = getReportSubject();
    return {
      screenshot: subject.screenshot,
      appState: redactAppState({
        ...api.getBugReportFacts(),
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
  const [expected, setExpected] = useState("");
  const [withScreenshot, setWithScreenshot] = useState(screenshot !== null);
  const [withAppState, setWithAppState] = useState(true);
  const [missing, setMissing] = useState(false);
  const [failure, setFailure] = useState("");
  const [opening, setOpening] = useState(false);
  const issue = issueFor({ description, expected, screenshot: withScreenshot, appState: withAppState ? appState : null });

  const open = async () => {
    if (!description.trim()) {
      setMissing(true);
      return;
    }
    setFailure("");
    setOpening(true);
    try {
      if (withScreenshot && screenshot) {
        try {
          await shareScreenshot(screenshot);
        } catch {
          setFailure("Could not share the screenshot. Turn it off to open the issue without it.");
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
          <Button variant="primary" label="Open GitHub issue" disabled={opening} onPress={() => void open()} />
        </>
      }
    >
      <Text className="font-body text-body text-text-muted">
        Issues are public. Write and attach nothing you would not show a stranger.
      </Text>
      <TextField
        testID="bug-description"
        label="What went wrong?"
        multiline
        textAlignVertical="top"
        value={description}
        error={missing && !description.trim() ? "Say what went wrong." : undefined}
        onChangeText={setDescription}
      />
      <TextField label="What did you expect? (optional)" multiline textAlignVertical="top" value={expected} onChangeText={setExpected} />
      <Card>
        <SectionHeader title="Attach" />
        <View className="flex-row flex-wrap gap-2">
          <Chip
            role="checkbox"
            label="Include screenshot"
            selected={withScreenshot}
            disabled={screenshot === null}
            onPress={() => setWithScreenshot(!withScreenshot)}
          />
          <Chip role="checkbox" label="Include app state" selected={withAppState} onPress={() => setWithAppState(!withAppState)} />
        </View>
        {screenshot === null && <Text className="font-body text-body text-text-muted">No screenshot could be taken.</Text>}
        {withScreenshot && screenshot !== null && (
          <>
            <Text className="font-body text-caption text-text-muted">
              Check it shows nothing private. It opens in the share sheet first: save it there, then attach it to the issue.
            </Text>
            <Image
              accessible
              accessibilityLabel="Screenshot of the screen being reported"
              source={{ uri: screenshot }}
              resizeMode="contain"
              className="h-80 w-full"
            />
          </>
        )}
      </Card>
      <Card>
        <SectionHeader title="Exactly what will be sent" />
        <Text className="font-strong text-body text-text">{issue.title || "No title yet"}</Text>
        <Text testID="issue-preview" selectable className="font-body text-caption text-text">
          {issue.body}
        </Text>
      </Card>
    </Screen>
  );
}
