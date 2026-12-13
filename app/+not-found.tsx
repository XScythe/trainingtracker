import { Stack } from "expo-router";
import { EmptyState } from "../src/components/ui/EmptyState";
import { Screen } from "../src/components/ui/Screen";

const options = { title: "Not found" };

/**
 * An address no screen answers. The router's own screen for it has no header, and so no way to report a bug.
 *
 * @public Consumed by expo-router.
 */
export default function NotFoundRoute() {
  return (
    <>
      <Stack.Screen options={options} />
      <Screen>
        <EmptyState icon="map-marker-question-outline" title="Nothing here" message="This address leads to no screen." />
      </Screen>
    </>
  );
}
