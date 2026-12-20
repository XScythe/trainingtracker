import { useGlobalSearchParams, useRouter, useSegments } from "expo-router";
import { captureScreen } from "react-native-view-shot";
import { setReportSubject } from "./reportSubject";
import { HeaderMenu } from "./ui/HeaderMenu";

/** Opens the bug report about the screen on show, which is captured before leaving it. */
export function useReportBug() {
  const router = useRouter();
  const segments: string[] = useSegments();
  const params = useGlobalSearchParams();

  return async () => {
    const route = { segments: [...segments], paramNames: Object.keys(params) };
    // A report without a screenshot is still worth sending.
    const screenshot = await captureScreen({ format: "png", result: "tmpfile" }).catch(() => null);
    setReportSubject({ route, screenshot });
    router.push("/report-bug");
  };
}

/** The header menu of a screen where a bug is met mid-task. */
export function ReportBugMenu() {
  const report = useReportBug();
  return <HeaderMenu items={[{ label: "Report a bug", onPress: () => void report() }]} />;
}
