import { Stack } from "expo-router";
import { LyftaImportScreen } from "../src/components/LyftaImportScreen";

/** @public Consumed by expo-router. */
export default function ImportRoute() {
  return (
    <>
      <Stack.Screen options={{ title: "Import" }} />
      <LyftaImportScreen />
    </>
  );
}
