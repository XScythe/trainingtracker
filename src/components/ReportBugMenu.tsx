import { useGlobalSearchParams, useRouter, useSegments } from "expo-router";
import { useEffect, useRef } from "react";
import { captureScreen } from "react-native-view-shot";
import { pictureFrom, setReportSubject, type ReportSubject } from "./reportSubject";
import { HeaderMenu } from "./ui/HeaderMenu";

/** The screen Settings was opened from, as it was: Settings holds the report for screens that have none of their own. */
let beforeSettings: Promise<ReportSubject> | null = null;

/** The longest Settings waits for the picture of the screen it is opened from. */
const SETTINGS_WAIT_MS = 250;

/** Looks at the screen on show: which one it is, and its picture. */
function useLook() {
  const segments: string[] = useSegments();
  const params = useGlobalSearchParams();
  return async (): Promise<ReportSubject> => {
    const route = { segments: [...segments], paramNames: Object.keys(params) };
    return { route, screenshot: await pictureFrom(captureScreen({ format: "png", result: "tmpfile" })) };
  };
}

function useOpenReport() {
  const router = useRouter();
  return async (looked: Promise<ReportSubject>) => {
    setReportSubject(await looked);
    router.push("/report-bug");
  };
}

/** Opens the bug report about the screen on show, which is captured before leaving it. */
export function useReportBug() {
  const look = useLook();
  const open = useOpenReport();
  return () => open(look());
}

/** Opens the bug report from Settings, about the screen Settings was opened from, or itself where nothing is known of that. */
export function useReportBugBeforeSettings() {
  const look = useLook();
  const open = useOpenReport();
  useEffect(
    () => () => {
      beforeSettings = null;
    },
    [],
  );
  return () => open(beforeSettings ?? look());
}

/** Opens Settings, with a look at the screen it is opened from. */
export function useOpenSettings() {
  const router = useRouter();
  const look = useLook();
  const opening = useRef(false);
  return async () => {
    // Tapped twice, it opens once.
    if (opening.current) return;
    opening.current = true;
    beforeSettings = look();
    await Promise.race([beforeSettings, new Promise((done) => setTimeout(done, SETTINGS_WAIT_MS))]);
    router.push("/settings");
    opening.current = false;
  };
}

/** The header menu of a screen where a bug is met mid-task. The screen is looked at before the menu opens over it. */
export function ReportBugMenu() {
  const look = useLook();
  const open = useOpenReport();
  const looked = useRef<Promise<ReportSubject> | null>(null);
  return (
    <HeaderMenu
      before={() => (looked.current = look())}
      items={[{ label: "Report a bug", icon: "bug-outline", onPress: () => void open(looked.current ?? look()) }]}
    />
  );
}
