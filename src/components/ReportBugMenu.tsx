import { useGlobalSearchParams, useRouter, useSegments } from "expo-router";
import { captureScreen } from "react-native-view-shot";
import { setReportSubject } from "./reportSubject";
import { HeaderMenu } from "./ui/HeaderMenu";

/** The header menu of every screen. Reporting a bug captures the screen before leaving it. */
export function ReportBugMenu() {
  const router = useRouter();
  const segments: string[] = useSegments();
  const params = useGlobalSearchParams();

  const report = async () => {
    const route = { segments: [...segments], paramNames: Object.keys(params) };
    // A report without a screenshot is still worth sending.
    const screenshot = await captureScreen({ format: "png", result: "tmpfile" }).catch(() => null);
    setReportSubject({ route, screenshot });
    router.push("/report-bug");
  };

  return <HeaderMenu items={[{ label: "Report a bug", onPress: () => void report() }]} />;
}
