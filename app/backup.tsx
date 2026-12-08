import { Stack } from "expo-router";
import { BackupScreen } from "../src/components/BackupScreen";

/** @public Consumed by expo-router. */
export default function BackupRoute() {
  return (
    <>
      <Stack.Screen options={{ title: "Backup and export" }} />
      <BackupScreen />
    </>
  );
}
