import { Text } from "react-native";
import { requestExactAlarmAccess } from "../../notifications/session-notification";
import { PressArea } from "../ui/PressArea";
import { useAlertMayBeLate } from "./useAlertMayBeLate";

/** Says beside a rest that its alert may be late, for as long as that is so; a press opens the system setting that fixes it. */
export function LateAlert() {
  return (
    useAlertMayBeLate() && (
      <PressArea accessibilityLabel="Allow exact alarms" onPress={requestExactAlarmAccess} className="justify-center">
        <Text className="text-center font-strong text-caption text-warning">The alert may be late. Allow exact alarms</Text>
      </PressArea>
    )
  );
}
