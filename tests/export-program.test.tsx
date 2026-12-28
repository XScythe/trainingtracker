import { fireEvent, render, screen } from "@testing-library/react-native";
import { Share } from "react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import * as backupFiles from "../src/components/backupFiles";
import { ExportProgramSheet } from "../src/components/ExportProgramSheet";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

jest.mock("../src/components/backupFiles", () => ({ saveToChosenFile: jest.fn(async () => true) }));

const bench: BundledExercise = {
  id: "bench",
  name: "Bench Press",
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
};

const setup = () => {
  const api = createAppDataApi(openTestDatabase(), [bench]);
  api.setTrainingExperience("beginner");
  const program = api.createProgram({ name: "Upper / Lower", goalProfile: "Hypertrophy" });
  const template = api.addWorkoutTemplate(program.id, "Upper A");
  api.addExerciseSlot(template.id, bench.id);
  return { api, program, template };
};
/** A finished Session of `workoutTemplateId` with one set, noted as `note`. */
const perform = (api: AppDataApi, workoutTemplateId: string | null, note: string) => {
  const session = api.startSession({ workoutTemplateId });
  const exercise = session.exercises[0] ?? api.addSessionExercise(session.id, bench.id);
  api.recordSetLog(exercise.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: 2, note });
  api.finishSession(session.id);
};
const open = async ({ api, program }: ReturnType<typeof setup>, without: string | null = null) => {
  const onClose = jest.fn();
  await render(
    <AppDataProvider api={api}>
      <ExportProgramSheet program={program} without={without} onClose={onClose} />
    </AppDataProvider>,
  );
  return onClose;
};
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const turnOn = (name: string) => fireEvent.press(screen.getByRole("switch", { name }));

const share = jest.spyOn(Share, "share");
const shared = () => (share.mock.lastCall![0] as { message: string }).message;
const save = jest.mocked(backupFiles.saveToChosenFile);
beforeEach(() => {
  share.mockReset().mockResolvedValue({ action: "sharedAction", activityType: undefined });
  save.mockReset().mockResolvedValue(true);
});

describe("exporting a Program", () => {
  it("shares the Program alone, until its Sessions and the body weight are added", async () => {
    const made = setup();
    perform(made.api, made.template.id, "of the Program");
    perform(made.api, null, "freestyle");
    made.api.addWeighIn({ weightKg: kg(80), recordedAt: Date.now() });
    const onClose = await open(made);
    expect(textProblems()).toEqual([]);
    await press("Share");
    expect(shared()).toContain("| 1 | Bench Press | chest | 3 |");
    expect(shared()).not.toMatch(/What I did|body weight/);
    expect(onClose).toHaveBeenCalledTimes(1);

    await turnOn("Add 1 Session");
    await turnOn("Add body weight");
    await press("Share");
    expect(shared()).toContain('- Bench Press: 60 × 8 (RIR 2, "of the Program")');
    expect(shared()).not.toContain("freestyle");
    expect(shared()).toMatch(/\| \d{4}-\d\d-\d\d \| 80 kg \|/);
  });

  it("saves it as a Markdown file named after the Program, and stays open when backed out of", async () => {
    const onClose = await open(setup());
    save.mockResolvedValueOnce(false);
    await press("Save as a file");
    expect(save).toHaveBeenLastCalledWith(
      expect.stringMatching(/^upper-lower-\d{4}-\d\d-\d\d\.md$/),
      "text/markdown",
      expect.stringContaining("# Program: Upper / Lower"),
    );
    expect(onClose).not.toHaveBeenCalled();
    save.mockRejectedValueOnce(new Error("no space left"));
    await press("Save as a file");
    expect(screen.getByText("Could not save it: no space left")).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Save as a file");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("offers only a file for what is too long for another app to take", async () => {
    const made = setup();
    perform(made.api, made.template.id, "x".repeat(100_000));
    await open(made);
    await turnOn("Add 1 Session");
    expect(screen.getByText("Too long to share. Save it as a file.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save as a file" })).toBeEnabled();
  });

  it("leaves out a Workout Template that is waiting to be deleted", async () => {
    const made = setup();
    const legs = made.api.addWorkoutTemplate(made.program.id, "Legs");
    await open(made, legs.id);
    await press("Share");
    expect(shared()).toContain("### 1. Upper A");
    expect(shared()).not.toContain("Legs");
  });
});
