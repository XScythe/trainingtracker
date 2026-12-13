import { useMemo, useState } from "react";
import { Modal, Text } from "react-native";
import type { CustomExerciseInput, Exercise } from "../data/api";
import type { ImportResult } from "../data/imports";
import { useAppData } from "./AppDataProvider";
import { blankExercise, ExerciseEditor } from "./ExerciseEditor";
import { ExerciseSearch, exerciseDetails } from "./ExerciseSearch";
import { ReportableView } from "./ReportableView";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/** What the screen is doing: listing the names, or finding or creating the Exercise for one of them. */
type View = { name: string; to: "search" | "create" } | null;

/**
 * Asks what each name the import did not know means. Nothing is taken for granted: each name is chosen once, saved as
 * an Exercise Mapping, and then the Sessions waiting for it are imported.
 */
export function ImportReview({
  result,
  onImported,
  onClose,
}: {
  result: ImportResult;
  onImported: (result: ImportResult) => void;
  onClose: () => void;
}) {
  const api = useAppData();
  const [view, setView] = useState<View>(null);
  const [chosen, setChosen] = useState<ReadonlyMap<string, Exercise>>(new Map());
  const suggestions = useMemo(() => api.suggestExercisesFor(result.unmatched.map((u) => u.name)), [api, result]);

  const choose = (name: string, exercise: Exercise) => {
    setChosen((current) => new Map(current).set(name, exercise));
    setView(null);
  };
  const create = (name: string, input: CustomExerciseInput) => {
    const created = api.createCustomExercise(input);
    // Creating it for this name is the confirmation: kept even if the review is left before saving.
    api.rememberExerciseMapping("lyfta", name, created.id);
    choose(name, created);
  };
  const save = () => {
    for (const [name, exercise] of chosen) api.rememberExerciseMapping("lyfta", name, exercise.id);
    const next = api.resumeLyftaImport(result);
    setChosen(new Map());
    onImported(next);
    if (next.unmatched.length === 0) onClose();
  };

  const list = (
    <Screen
      footer={
        <>
          <Button variant="primary" label="Save and import" disabled={chosen.size === 0} onPress={save} />
          <Button label="Close" onPress={onClose} />
        </>
      }
    >
      <SectionHeader variant="title" title="Review exercise names" />
      <Text className="font-body text-body text-text-muted">
        Choose what each name means. Its Sessions are then imported, and later imports know it.
      </Text>
      {result.unmatched.map(({ name, waitingSessions }) => {
        const suggested = suggestions.get(name) ?? [];
        const own = chosen.get(name);
        const rows = [
          ...suggested.map(({ exercise, confidence }) => ({
            exercise,
            subtitle: `${Math.round(confidence * 100)}% match · ${exerciseDetails(exercise)}`,
          })),
          // One found by searching, or just created, stands with them.
          ...(own && !suggested.some((s) => s.exercise.id === own.id) ? [{ exercise: own, subtitle: exerciseDetails(own) }] : []),
        ];
        return (
          <Card key={name}>
            <SectionHeader title={name} />
            <Text className="font-body text-caption text-text-muted">
              {`${waitingSessions} ${waitingSessions === 1 ? "Session" : "Sessions"} waiting`}
            </Text>
            {suggested.length === 0 && <Text className="font-body text-body text-text-muted">No similar Exercise found.</Text>}
            {rows.map(({ exercise, subtitle }) => (
              <ListRow
                key={exercise.id}
                title={exercise.name}
                subtitle={subtitle}
                accessibilityLabel={`${exercise.name} for ${name}`}
                selected={own?.id === exercise.id}
                onPress={() => choose(name, exercise)}
              />
            ))}
            <Button label="Search library" name={name} onPress={() => setView({ name, to: "search" })} />
            <Button label="Create Custom Exercise" name={name} onPress={() => setView({ name, to: "create" })} />
          </Card>
        );
      })}
    </Screen>
  );

  const back = () => setView(null);
  return (
    <Modal visible animationType="slide" onRequestClose={view ? back : onClose}>
      <ReportableView source={["import", view === null ? "review" : view.to === "search" ? "search" : "new-exercise"]}>
        {view === null && list}
        {view?.to === "search" && (
          <ExerciseSearch title={`Exercise for ${view.name}`} onPick={(exercise) => choose(view.name, exercise)} onCancel={back} />
        )}
        {view?.to === "create" && (
          <Screen scroll={false} footer={<Button label="Cancel" onPress={back} />}>
            <SectionHeader variant="title" title="New Custom Exercise" />
            <ExerciseEditor
              initial={{ ...blankExercise, name: view.name }}
              withPhoto
              submitLabel="Create Custom Exercise"
              onSubmit={(input) => create(view.name, input)}
            />
          </Screen>
        )}
      </ReportableView>
    </Modal>
  );
}
