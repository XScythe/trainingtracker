import { useState } from "react";
import { Share, Text } from "react-native";
import type { AppDataApi, Program } from "../data/api";
import { programMarkdown } from "../domain/program-markdown";
import { slotsSeconds } from "../domain/session-length";
import { dateText } from "../domain/trend-weight";
import { useAppData } from "./AppDataProvider";
import { saveToChosenFile } from "./backupFiles";
import { readProgramChecks } from "./ProgramInsights";
import { counted } from "./sessionFormat";
import { BottomSheet } from "./ui/BottomSheet";
import { Button } from "./ui/Button";
import { SwitchRow } from "./ui/SwitchRow";

/** The most characters handed to another app: Android refuses to pass on more than about half a million, less what else is under way. */
const MOST_SHARED = 100_000;

/** The Program as it is now, its Workout Template waiting to be deleted (`without`) left out, and what could go along with it. */
function readProgram(api: AppDataApi, program: Program, without: string | null) {
  const templates = api.listWorkoutTemplates(program.id).filter(({ id }) => id !== without);
  const own = new Set(templates.map(({ id }) => id));
  const checks = readProgramChecks(api, program, without);
  return {
    sessions: api.listSessions().filter(({ workoutTemplateId }) => workoutTemplateId !== null && own.has(workoutTemplateId)),
    weighIns: api.listWeighIns(),
    written: {
      name: program.name,
      goalProfile: program.goalProfile,
      trainingExperience: api.getTrainingExperience(),
      trainingDays: api.getTrainingDays(program.id),
      equipment: api.getActiveGymProfile()?.equipment ?? null,
      unit: api.getWeightUnit() ?? "kg",
      hardSets: checks && { range: checks.targets.hardSetsPerMusclePerWeek, muscles: checks.hardSets },
      workoutTemplates: templates.map(({ id, name, expectedMinutes }) => {
        const slots = api.listExerciseSlots(id).map((slot) => {
          const exercise = api.getExercise(slot.exerciseId);
          return { ...slot, primaryMuscles: exercise?.primaryMuscles ?? [], unilateral: exercise?.unilateral ?? false };
        });
        const isUnilateral = (exerciseId: string) => slots.some((slot) => slot.exerciseId === exerciseId && slot.unilateral);
        return { name, slots, seconds: expectedMinutes === null ? slotsSeconds(slots, isUnilateral) : expectedMinutes * 60 };
      }),
    },
  };
}

/** A file name from the Program's name: "Upper / Lower" gives "upper-lower". */
const fileNameOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "") || "program";

/**
 * Writes a Program out as Markdown, to share with an app such as an assistant's or to save as a file. What was performed and what the
 * user weighed go along only when switched on, since the text leaves the phone.
 */
export function ExportProgramSheet({ program, without, onClose }: { program: Program; without: string | null; onClose: () => void }) {
  const api = useAppData();
  const [{ sessions, weighIns, written }] = useState(() => readProgram(api, program, without));
  const [withSessions, setWithSessions] = useState(false);
  const [withWeighIns, setWithWeighIns] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const text = programMarkdown({ ...written, sessions: withSessions ? sessions : null, weighIns: withWeighIns ? weighIns : null }, now);
  const tooLong = text.length > MOST_SHARED;

  /** Runs one of the two at a time; the sheet closes once the text has gone somewhere. */
  const run = async (failed: string, action: () => Promise<boolean>) => {
    setBusy(true);
    setFailure(null);
    try {
      if (await action()) onClose();
    } catch (error) {
      setFailure(`${failed}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };
  const share = () =>
    run("Could not share it", async () => (await Share.share({ message: text, title: program.name })).action === Share.sharedAction);
  const save = () =>
    run("Could not save it", () => saveToChosenFile(`${fileNameOf(program.name)}-${dateText(now)}.md`, "text/markdown", text));

  return (
    <BottomSheet
      title="Export Program"
      onClose={onClose}
      footer={
        <>
          {(failure ?? tooLong) && (
            <Text accessibilityLiveRegion="polite" className={`font-body text-body ${failure ? "text-danger" : "text-text"}`}>
              {failure ?? "Too long to share. Save it as a file."}
            </Text>
          )}
          <Button
            variant="primary"
            size="large"
            icon="share-variant"
            label="Share"
            disabled={busy || tooLong}
            onPress={() => void share()}
          />
          <Button icon="content-save-outline" label="Save as a file" disabled={busy} onPress={() => void save()} />
        </>
      }
    >
      {sessions.length > 0 && (
        <SwitchRow
          icon="history"
          label={`Add ${counted(sessions.length, "Session")}`}
          value={withSessions}
          onValueChange={setWithSessions}
        />
      )}
      {weighIns.length > 0 && (
        <SwitchRow icon="scale-bathroom" label="Add body weight" value={withWeighIns} onValueChange={setWithWeighIns} />
      )}
      {sessions.length === 0 && weighIns.length === 0 && (
        <Text className="font-body text-body text-text">
          The Program as it is planned. Sessions and Weigh-ins can be added once there are any.
        </Text>
      )}
    </BottomSheet>
  );
}
