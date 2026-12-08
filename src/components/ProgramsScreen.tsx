import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { useAppData } from "./AppDataProvider";
import { ProgramForm } from "./ProgramForm";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

export function ProgramsScreen() {
  const api = useAppData();
  const router = useRouter();
  const [programs, setPrograms] = useState(() => api.listPrograms());
  const [adding, setAdding] = useState(false);
  const refresh = () => setPrograms(api.listPrograms());
  useFocusEffect(useCallback(() => setPrograms(api.listPrograms()), [api]));
  const open = (id: string) => router.push({ pathname: "/programs/[id]", params: { id } });

  // The new Program's form goes first, where it is seen however many Programs there are.
  const screen = (form: ReactNode, footer: ReactNode) => (
    <Screen footer={footer}>
      {form}
      {programs.length === 0 && <EmptyState icon="clipboard-list-outline" title="No Programs yet." />}
      {programs.map((program) => (
        <Card key={program.id}>
          <SectionHeader title={program.active ? `${program.name} (active)` : program.name} />
          <Text className="font-body text-caption text-text-muted">{program.goalProfile}</Text>
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={program.active ? "Deactivate" : "Activate"}
              name={program.name}
              onPress={() => {
                api.setActiveProgram(program.active ? null : program.id);
                refresh();
              }}
            />
            <Button label="Edit" name={program.name} onPress={() => open(program.id)} />
            <Button
              variant="danger"
              label="Delete"
              name={program.name}
              onPress={() => {
                api.deleteProgram(program.id);
                refresh();
              }}
            />
          </View>
        </Card>
      ))}
    </Screen>
  );

  if (!adding) return screen(null, <Button variant="primary" label="New Program" onPress={() => setAdding(true)} />);
  return (
    <ProgramForm
      initial={{ name: "", goalProfile: "Hypertrophy" }}
      submitLabel="Create Program"
      submitVariant="primary"
      onSubmit={(settings) => {
        const created = api.createProgram(settings);
        setAdding(false);
        refresh();
        open(created.id);
      }}
    >
      {screen}
    </ProgramForm>
  );
}
