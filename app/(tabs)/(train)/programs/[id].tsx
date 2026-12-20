import { useLocalSearchParams } from "expo-router";
import { useAppData } from "../../../../src/components/AppDataProvider";
import { ProgramEditor } from "../../../../src/components/ProgramEditor";
import { EmptyState } from "../../../../src/components/ui/EmptyState";
import { Screen } from "../../../../src/components/ui/Screen";

/** @public Consumed by expo-router. */
export default function EditProgramRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const program = useAppData().getProgram(id);
  if (!program)
    return (
      <Screen>
        <EmptyState title="Program not found." />
      </Screen>
    );
  return <ProgramEditor program={program} />;
}
