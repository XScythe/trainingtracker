import { fireEvent, screen } from "@testing-library/react-native";

/** `text` as it is, inside a regular expression. */
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The number of the Exercise's first set still to log; null with none left. */
const openNumber = (exercise: string): number | null => {
  const [first] = screen.queryAllByRole("button", { name: new RegExp(`^Log set \\d+ ${literal(exercise)}$`) });
  return first ? Number(String(first.props.accessibilityLabel).split(" ")[2]) : null;
};

/**
 * The set the Exercise logs next, as its controls name it, e.g. "set 2 Bench Press"; once every prescribed set is logged,
 * one is added.
 */
export const nextSet = async (exercise: string): Promise<string> => {
  if (openNumber(exercise) === null) await fireEvent.press(screen.getByRole("button", { name: `Add set ${exercise}` }));
  return `set ${openNumber(exercise)!} ${exercise}`;
};

/** Taps the ✓ of the Exercise's next set, as its row is filled. */
export const tapLog = async (exercise: string) => {
  const set = await nextSet(exercise);
  await fireEvent.press(screen.getByRole("button", { name: `Log ${set}` }));
};

/** Chooses `action` from the Exercise's ⋮, e.g. "Swap"; `target` names what it acts on where that is not the Exercise. */
export const chooseExercise = async (action: string, exercise: string, target = exercise) => {
  await fireEvent.press(screen.getByRole("button", { name: `Options ${exercise}` }));
  await fireEvent.press(screen.getByRole("button", { name: `${action} ${target}` }));
};

/** Moves `target` one place from the Exercise's ⋮ Reorder sheet, as a screen reader does from its drag handle. */
export const reorder = async (action: "Move up" | "Move down", exercise: string, target = exercise) => {
  await chooseExercise("Reorder", exercise);
  const actionName = action === "Move up" ? "decrement" : "increment";
  await fireEvent(screen.getByLabelText(`Reorder ${target}`), "accessibilityAction", { nativeEvent: { actionName } });
  await fireEvent.press(screen.getByRole("button", { name: "Done reordering" }));
};

/** Whether the Exercise's ⋮ offers `action`; the menu is closed again. */
export const offers = async (action: string, exercise: string) => {
  await fireEvent.press(screen.getByRole("button", { name: `Options ${exercise}` }));
  const offered = screen.queryByRole("button", { name: `${action} ${exercise}` }) !== null;
  await fireEvent.press(screen.getByRole("button", { name: "Close" }));
  return offered;
};

/** The logged sets in screen order, each as "N. <what was logged>", read from the accessible name of its filled ✓. */
export const expectSetLogs = (texts: string[]) => {
  const checks = screen.queryAllByTestId("set-log");
  expect(checks).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) {
    const [, number, logged] = /^(\d+)\. (.*)$/.exec(text)!;
    expect(checks[i]).toHaveAccessibleName(new RegExp(`^Logged set ${number} [^:]+: ${literal(logged)}$`));
  }
};

/** The accessible names of the elements with `testID`, in order. */
export const expectNames = (testID: string, names: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(names.length);
  for (const [i, name] of names.entries()) expect(elements[i]).toHaveAccessibleName(name);
};

/** The `label` field, e.g. "Reps", of the set the Exercise logs next. */
export const nextField = (label: string, exercise: string) => screen.getByLabelText(`${label} set ${openNumber(exercise)!} ${exercise}`);

/** The ✓ of the set the Exercise logs next. */
export const nextCheck = (exercise: string) => screen.getByRole("button", { name: `Log set ${openNumber(exercise)!} ${exercise}` });

/** Chooses each of `choices`, e.g. "Failure" and "RIR 0", in the sheet of the set the Exercise logs next. */
export const chooseSet = async (exercise: string, ...choices: string[]) => {
  const set = await nextSet(exercise);
  await fireEvent.press(screen.getByRole("button", { name: `Options ${set}` }));
  for (const choice of choices) await fireEvent.press(screen.getByRole("radio", { name: `${choice} ${set}` }));
  await fireEvent.press(screen.getByRole("button", { name: `Done ${set}` }));
};

/** Which of `choices` the sheet of the set the Exercise logs next shows as chosen; the sheet is closed again. */
export const chosen = async (exercise: string, ...choices: string[]) => {
  const set = await nextSet(exercise);
  await fireEvent.press(screen.getByRole("button", { name: `Options ${set}` }));
  const picked = choices.filter((choice) => screen.queryByRole("radio", { name: `${choice} ${set}`, checked: true }) !== null);
  await fireEvent.press(screen.getByRole("button", { name: `Done ${set}` }));
  return picked;
};

/** What the Exercise's header says of its plan to a screen reader, where the screen shows icons. */
export const expectPlan = (exercise: string, plan: string) =>
  expect(screen.getByRole("button", { name: `Hide sets ${exercise}` })).toHaveProp("accessibilityHint", expect.stringContaining(plan));

type Drawn = ReturnType<typeof screen.getByRole>;
const drawsAccent = (node: Drawn): boolean =>
  String(node.props.className).split(" ").includes("bg-accent") ||
  node.children.some((child) => typeof child !== "string" && drawsAccent(child));

/** Finishes the live Session: at once when every set is logged, else past the question that asks. */
export const finishSession = async () => {
  await fireEvent.press(screen.getByRole("button", { name: "Finish Session" }));
  const sure = screen.queryByRole("button", { name: "Finish now" });
  if (sure) await fireEvent.press(sure);
};

/**
 * The accessible names of the buttons that show the accent, on themselves or on a box drawn inside them; but not the button at the
 * bottom of the live Session that logs the next set, which is its ✓ again, nor how far an
 * Exercise is, which its header draws.
 */
export const accented = () =>
  screen
    .queryAllByRole("button")
    .filter(
      (button) =>
        // The strip above the tables holds a progress bar, and the time in the color of its pace.
        button.props.testID !== "session-progress" &&
        button.props.testID !== "log-next-set" &&
        button.props.accessibilityState?.expanded === undefined &&
        drawsAccent(button),
    )
    .map((button) => String(button.props.accessibilityLabel));
