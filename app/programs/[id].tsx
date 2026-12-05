import { useLocalSearchParams } from "expo-router";
import { Text } from "react-native";
import { useAppData } from "../../src/components/AppDataProvider";
import { ProgramEditor } from "../../src/components/ProgramEditor";

/** @public Consumed by expo-router. */
export default function EditProgramRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const program = useAppData().getProgram(id);
  if (!program) return <Text className="p-6">Program not found.</Text>;
  return <ProgramEditor program={program} />;
}
