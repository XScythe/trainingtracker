import * as Application from "expo-application";
import { Directory, File, Paths } from "expo-file-system";
import { shareAsync } from "expo-sharing";
import { useState } from "react";
import { Image, Linking, Platform, Text, View } from "react-native";
import type { AppDataApi } from "../data/api";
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

/** A database that would not open or update is itself a thing to report, so what cannot be read is left unknown. */
function readFacts(api: AppDataApi) {
  try {
    return api.getBugReportFacts();
  } catch {
    return { schemaVersion: null, rowCounts: null, sessionInProgress: null };
  }
}

/**
 * Writes the screenshot into a folder the user picks in Android's own picker, so the browser's attachment picker can
 * reach it whatever happens next. Rejects, leaving no file, when none is picked or it cannot be written.
 */
async function saveScreenshot(captured: string): Promise<void> {
  const folder = await Directory.pickDirectoryAsync();
  const saved = folder.createFile(`trainingtracker-bug-report-${Date.now()}.png`, "image/png");
  try {
    await saved.write(await new File(captured).bytes());
  } catch (error) {
    saved.delete();
    throw error;
  }
}

/** Offers a copy to the share sheet, replacing the last report's. */
async function shareScreenshot(captured: string): Promise<void> {
  const saved = new File(Paths.document, "trainingtracker-bug-report.png");
  await new File(captured).copy(saved, { overwrite: true });
  await shareAsync(saved.uri, { mimeType: "image/png", dialogTitle: "Share the screenshot (already saved)" });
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
          await saveScreenshot(screenshot);
        } catch {
          setFailure("The screenshot was not saved. Choose a folder for it, or turn it off to open the issue without it.");
          return;
        }
        // It is saved, so the sheet is only another way to hand it on: the issue opens whatever happens there.
        await shareScreenshot(screenshot).catch(() => {});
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
          <Button variant="primary" size="large" label="Open GitHub issue" disabled={opening} onPress={() => void open()} />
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
              Check it shows nothing private. First choose a folder to save it in, such as Pictures, and attach it to the issue from there.
              The share sheet follows.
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
