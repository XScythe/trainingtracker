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
  if (openNumber(exercise) === null) await fireEvent.press(screen.getByRole("button", { name: `+ Add set ${exercise}` }));
  return `set ${openNumber(exercise)!} ${exercise}`;
};

/** Taps the ✓ of the Exercise's next set, as its row is filled. */
export const tapLog = async (exercise: string) => {
  const set = await nextSet(exercise);
  await fireEvent.press(screen.getByRole("button", { name: `Log ${set}` }));
};
