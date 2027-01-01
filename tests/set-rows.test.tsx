import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { Keyboard } from "react-native";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { focusedField, installPhone, keyboardIsUp, settle, tapField, typeOnKeyboard } from "./support/focus";
import { accented } from "./support/set-table";
import { choose, expectTable, field, fill, logLongPress, openLift, press, rowCount, show, type } from "./support/set-rows";

jest.mock("react-native/Libraries/Components/TextInput/TextInput", () => require("./support/focus").focusableTextInput());
jest.mock("expo-router", () => ({ useFocusEffect: () => undefined, useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: "light" } }));
jest.setTimeout(60000);

beforeEach(() => {
  jest.restoreAllMocks();
  installPhone();
});

const del = async (number: number) => {
  await logLongPress(number);
  await press(`Delete set ${number} Lift`);
};
const remove = async (number: number) => {
  await press(`Options set ${number} Lift`);
  await press(`Remove set ${number} Lift`);
};
const offersRemove = async (number: number) => {
  await press(`Options set ${number} Lift`);
  const offered = screen.queryByRole("button", { name: `Remove set ${number} Lift` }) !== null;
  await press(`Done set ${number} Lift`);
  return offered;
};

/** Three prescribed sets, each row typed differently. */
const three = async () => {
  await openLift();
  await fill([1, "31", "1"], [2, "32", "2"], [3, "33", "3"]);
};

describe("a row keeps its place, its values and its side", () => {
  it.each<{ when: string; steps: () => Promise<void>; rows: string[] }>([
    { when: "a later row is logged first", steps: () => press("Log set 2 Lift"), rows: ["1 31×1", "2 32×2 ✓", "3 33×3"] },
    { when: "the last row is logged first", steps: () => press("Log set 3 Lift"), rows: ["1 31×1", "2 32×2", "3 33×3 ✓"] },
    {
      when: "the rows are logged in reverse",
      steps: async () => {
        for (const n of [3, 2, 1]) await press(`Log set ${n} Lift`);
      },
      rows: ["1 31×1 ✓", "2 32×2 ✓", "3 33×3 ✓"],
    },
    {
      when: "a logged row between two open ones is deleted",
      steps: async () => {
        await press("Log set 2 Lift");
        await del(2);
      },
      rows: ["1 31×1", "2 33×3", "3 ×"],
    },
    {
      when: "the deletion is undone",
      steps: async () => {
        await press("Log set 2 Lift");
        await del(2);
        await press("Undo");
      },
      rows: ["1 31×1", "2 32×2 ✓", "3 33×3"],
    },
    {
      when: "a row is typed into after a deletion, then undone",
      steps: async () => {
        await press("Log set 2 Lift");
        await del(2);
        await fill([3, "39", "9"]);
        await press("Undo");
      },
      rows: ["1 31×1", "2 32×2 ✓", "3 33×3", "4 39×9"],
    },
    {
      when: "a logged row becomes a warm-up",
      steps: async () => {
        await press("Log set 2 Lift");
        await choose(2, "Warm-up");
      },
      rows: ["1 31×1", "W 32×2 ✓", "2 33×3", "3 ×"],
    },
    {
      when: "it becomes a Working set again",
      steps: async () => {
        await press("Log set 2 Lift");
        await choose(2, "Warm-up");
        await choose(2, "Working");
      },
      rows: ["1 31×1", "2 32×2 ✓", "3 33×3"],
    },
    {
      when: "an open row becomes a warm-up and back",
      steps: async () => {
        await choose(2, "Warm-up");
        await choose(2, "Working");
      },
      rows: ["1 31×1", "2 32×2", "3 33×3"],
    },
    {
      when: "a logged warm-up becomes a Hard Set after every row was typed",
      steps: async () => {
        await choose(1, "Warm-up");
        await fill([4, "34", "4"]);
        await press("Log set 1 Lift");
        await choose(1, "Working");
      },
      rows: ["1 31×1 ✓", "2 32×2", "3 33×3", "4 34×4"],
    },
    {
      when: "an added row is logged before the prescribed ones",
      steps: async () => {
        await press("Add set Lift");
        await fill([4, "34", "4"]);
        await press("Log set 4 Lift");
      },
      rows: ["1 31×1", "2 32×2", "3 33×3", "4 34×4 ✓"],
    },
    {
      when: "the first of two added rows is removed",
      steps: async () => {
        await press("Add set Lift");
        await press("Add set Lift");
        await fill([4, "34", "4"], [5, "35", "5"]);
        await remove(4);
      },
      rows: ["1 31×1", "2 32×2", "3 33×3", "4 35×5"],
    },
  ])("when $when", async ({ steps, rows }) => {
    await three();
    await steps();
    expect(rowCount()).toBe(rows.length);
    expectTable(rows);
  });

  it("keeps each row beside the previous set of its position when a later row is copied and logged first", async () => {
    await openLift({
      history: [
        [20, 8],
        [22, 7],
        [24, 6],
      ],
    });
    await press("Previous set 2 Lift: 22 kg × 7 reps");
    await press("Log set 2 Lift");
    expect(screen.getAllByTestId("previous-set").map((e) => e.props.accessibilityLabel as string)).toEqual([
      "Previous set 1 Lift: 20 kg × 8 reps",
      "Previous set 2 Lift: 22 kg × 7 reps, now the same",
      "Previous set 3 Lift: 24 kg × 6 reps",
    ]);
    expect(screen.getByRole("button", { name: /^Logged set 2 Lift: 22 kg × 7 reps/ })).toBeTruthy();
  });

  /** Two prescribed sets of a unilateral Exercise: the first right-side row typed. */
  const sided = async () => {
    await openLift({ unilateral: true, sets: 2 });
    await fill([1, "31", "1"], [2, "32", "2"]);
  };

  it.each(["Working", "Drop", "Failure", "Warm-up"])(
    "keeps the other rows' sides when the row before them changes side as a %s set and is logged",
    async (setType) => {
      await sided();
      await choose(1, setType, "Right");
      await press("Log set 1 Lift");
      const first = { Working: "1 R", Drop: "D R", Failure: "F R", "Warm-up": "W R" }[setType]!;
      const second = setType === "Warm-up" ? "1 R" : "2 R";
      expect(screen.getByRole("button", { name: "Options set 1 Lift" })).toHaveTextContent(first, { exact: true });
      expect(screen.getByRole("button", { name: "Options set 2 Lift" })).toHaveTextContent(second, { exact: true });
      expect(field("Load (kg) set 2 Lift")).toHaveDisplayValue("32");
      expect(field("Reps set 2 Lift")).toHaveDisplayValue("2");
      // Both sides still get two sets each, a warm-up being none of them.
      const labels = screen.getAllByRole("button", { name: /^Options set \d+ Lift$/ });
      const hard = labels.slice(setType === "Warm-up" ? 1 : 0);
      for (const side of ["L", "R"]) {
        expect(hard.filter((b) => within(b).queryByText(new RegExp(` ${side}$`)) !== null)).toHaveLength(2);
      }
    },
  );

  it.each<{ when: string; steps: () => Promise<void>; rows: string[] }>([
    {
      when: "the right side is logged first",
      steps: () => press("Log set 2 Lift"),
      rows: ["1 L 31×1", "1 R 32×2 ✓", "2 L 31×1", "2 R 31×1"],
    },
    {
      when: "a logged row changes side",
      steps: async () => {
        await press("Log set 1 Lift");
        await choose(1, "Right");
      },
      rows: ["1 R 31×1 ✓", "2 R 32×2", "1 L 31×1", "2 L 31×1"],
    },
  ])("keeps the sides when $when", async ({ steps, rows }) => {
    await sided();
    await steps();
    // Untyped rows repeat the set just logged, so only the typed ones are told apart here.
    for (const [i, row] of rows.entries()) {
      const label = row.slice(0, 3);
      expect(screen.getByRole("button", { name: `Options set ${i + 1} Lift` })).toHaveTextContent(label, { exact: true });
    }
    expect(rowCount()).toBe(rows.length);
    expect(field("Load (kg) set 2 Lift")).toHaveDisplayValue("32");
  });
});

describe("a set added by hand stays the added one, whatever its Set Type", () => {
  const LOAD_TYPES: LoadType[] = ["external", "bodyweight", "assisted", "time", "distance"];
  /** A freestyle Exercise, then prescriptions of one and three sets, with sets left and with all of them done. */
  const STATES = [
    { state: "without a Set Prescription", sets: null, done: 0 },
    { state: "with one set left of one", sets: 1, done: 0 },
    { state: "with every set of one done", sets: 1, done: 1 },
    { state: "with two sets left of three", sets: 3, done: 1 },
    { state: "with every set of three done", sets: 3, done: 3 },
  ];
  const CASES = LOAD_TYPES.flatMap((loadType) =>
    [false, true].flatMap((unilateral) => STATES.map((s) => ({ loadType, unilateral, ...s }))),
  );
  const AMOUNT = { external: "Reps", bodyweight: "Reps", assisted: "Reps", time: "Seconds", distance: "Distance (km)" } as const;

  it.each(CASES)("$loadType, unilateral $unilateral, $state", async ({ loadType, unilateral, sets, done }) => {
    await openLift({ loadType, unilateral, sets, done });
    const before = rowCount();
    await press("Add set Lift");
    const added = before + 1;
    await choose(added, "Warm-up");
    expect(rowCount()).toBe(added);
    expect(screen.getByRole("button", { name: `Options set ${added} Lift` })).toHaveTextContent(/^W/);
    const removable = [];
    for (let n = 1; n <= added; n++) {
      if (screen.queryByRole("button", { name: `Log set ${n} Lift` }) && (await offersRemove(n))) removable.push(n);
    }
    // A planned set can go too, but not the last one planned: that Exercise is skipped.
    const open = Array.from({ length: added }, (_, i) => i + 1).filter((n) => screen.queryByRole("button", { name: `Log set ${n} Lift` }));
    expect(removable).toEqual(sets === 1 ? [added] : open);

    const load = screen.queryByLabelText(new RegExp(`^(Load|Added load|Assistance) \\(kg\\) set ${added} Lift$`));
    if (load) await type(load.props.accessibilityLabel as string, "10");
    await type(`${AMOUNT[loadType]} set ${added} Lift`, "5");
    await press(`Log set ${added} Lift`);
    expect(screen.getByRole("button", { name: new RegExp(`^Logged set \\d+ Lift:.*warm-up`) })).toBeTruthy();
    expect(rowCount()).toBe(added);
  });

  it.each(["Working", "Drop", "Failure", "Warm-up"])("can be removed again as a %s set", async (setType) => {
    await openLift();
    await press("Add set Lift");
    await choose(4, setType);
    await remove(4);
    expect(rowCount()).toBe(3);
  });
});

describe("the set expected next, with a set added by hand", () => {
  it("keeps the accent on the prescribed set left over when the added one was logged first", async () => {
    await openLift();
    await press("Add set Lift");
    await fill([1, "31", "1"], [2, "32", "2"], [3, "33", "3"], [4, "34", "4"]);
    for (const n of [4, 1, 2]) await press(`Log set ${n} Lift`);
    expect(accented()).toEqual(["Log set 3 Lift"]);
    await press("Log set 3 Lift");
    expect(accented()).toEqual(["Finish Session"]);
  });
});

describe("warm-ups inserted by the helper", () => {
  it("go before the rows still to log, which keep what was typed", async () => {
    await openLift();
    await fill([1, "60", "1"], [2, "62", "2"], [3, "64", "3"]);
    await press("Options Lift");
    await press("Warm-up Lift");
    await press("Add warm-ups Lift");
    const warmUps = rowCount() - 3;
    // None is done until it is logged.
    expect(screen.queryByTestId("set-log")).toBeNull();
    expect(warmUps).toBeGreaterThan(0);
    for (const [i, [load, reps]] of [
      ["60", "1"],
      ["62", "2"],
      ["64", "3"],
    ].entries()) {
      expect(field(`Load (kg) set ${warmUps + i + 1} Lift`)).toHaveDisplayValue(load);
      expect(field(`Reps set ${warmUps + i + 1} Lift`)).toHaveDisplayValue(reps);
    }
  });

  it("are the next sets, one after the other, and gone once a Hard Set is logged before the last", async () => {
    await openLift();
    await fill([1, "30", "1"], [2, "32", "2"], [3, "34", "3"]);
    await press("Options Lift");
    await press("Warm-up Lift");
    await press("Add warm-ups Lift");
    const warmUps = rowCount() - 3;
    expect(warmUps).toBeGreaterThan(1);
    expect(accented()).toEqual(["Log set 1 Lift"]);
    await press("Log set 1 Lift");
    expect(accented()).toEqual(["Log set 2 Lift"]);
    await press(`Log set ${warmUps + 1} Lift`);
    // The warm-up done stays; the others were for a set that is over.
    expect(rowCount()).toBe(4);
    expect(field("Load (kg) set 2 Lift")).toHaveDisplayValue("30");
    expect(field("Load (kg) set 3 Lift")).toHaveDisplayValue("32");
    expect(accented()).toEqual(["Log set 3 Lift"]);
  });

  it("are taken out again with one press, and offer what is left once some were done", async () => {
    await openLift();
    await fill([1, "30", "1"]);
    await press("Options Lift");
    await press("Warm-up Lift");
    const steps = screen.getAllByTestId("warm-up-suggestion").length;
    await press("Add warm-ups Lift");
    await press("Log set 1 Lift");
    await press("Options Lift");
    await press("Warm-up Lift");
    expect(screen.getAllByTestId("warm-up-suggestion")).toHaveLength(steps - 1);
    await press("Skip warm-ups Lift");
    expect(rowCount()).toBe(4);
    await press("Options Lift");
    await press("Warm-up Lift");
    expect(screen.getAllByTestId("warm-up-suggestion")).toHaveLength(steps - 1);
  });
});

describe("focus after ✓", () => {
  /** Types on the keyboard and reads it back from the row it must have landed in. */
  const expectTypingInto = async (label: string) => {
    await typeOnKeyboard("77");
    expect(field(label)).toHaveDisplayValue("77");
  };
  /** ✓, and the frames after it. */
  const log = async (number: number) => {
    await press(`Log set ${number} Lift`);
    await settle();
  };
  /** The keyboard put away, as the back key does it, which leaves no field focused. */
  const putAway = () => act(() => Keyboard.dismiss());

  it.each([true, false])("goes to the next row, with the keyboard left as it was (up: %s)", async (up) => {
    await three();
    installPhone({ keyboardUp: up });
    await log(1);
    expect(keyboardIsUp()).toBe(up);
    await expectTypingInto("Load (kg) set 2 Lift");
  });

  it("goes to the earlier row still to log when a later one was logged", async () => {
    await three();
    await log(2);
    await typeOnKeyboard("77");
    expect(field("Load (kg) set 1 Lift")).toHaveDisplayValue("77");
  });

  it.each([true, false])("goes to the distance of a row without a load column (keyboard up: %s)", async (up) => {
    await openLift({ loadType: "distance" });
    await type("Distance (km) set 1 Lift", "2");
    installPhone({ keyboardUp: up });
    await log(1);
    expect(keyboardIsUp()).toBe(up);
    await expectTypingInto("Distance (km) set 2 Lift");
  });

  it.each([
    { kind: "load", options: { sets: null }, label: "Load (kg) set 2 Lift" },
    { kind: "distance", options: { sets: null, loadType: "distance" }, label: "Distance (km) set 2 Lift" },
  ] as const)("keeps the keyboard up for the $kind row a freestyle Exercise gains", async ({ options, label }) => {
    await openLift(options);
    await tapField(label.replace("set 2", "set 1"));
    await typeOnKeyboard("2");
    if (options.loadType === undefined) {
      await tapField("Reps set 1 Lift");
      await typeOnKeyboard("5");
    }
    await log(1);
    expect(keyboardIsUp()).toBe(true);
    await expectTypingInto(label);
  });

  it("brings the keyboard up again for a tap on a field it moved to with the keyboard away", async () => {
    await three();
    await log(1);
    await tapField("Load (kg) set 2 Lift");
    expect(keyboardIsUp()).toBe(true);
    await expectTypingInto("Load (kg) set 2 Lift");
  });

  it("goes to the set a freestyle Exercise gains, with the keyboard away", async () => {
    await openLift({ sets: null });
    await fill([1, "31", "1"]);
    await log(1);
    expect(keyboardIsUp()).toBe(false);
    await expectTypingInto("Load (kg) set 2 Lift");
  });

  it("goes to the last of two quick ✓, with the keyboard away", async () => {
    await three();
    await press("Log set 1 Lift");
    await log(2);
    expect(keyboardIsUp()).toBe(false);
    await expectTypingInto("Load (kg) set 3 Lift");
  });

  it("leaves the keyboard as it was at each ✓", async () => {
    await three();
    await log(1);
    expect(keyboardIsUp()).toBe(false);
    await tapField("Reps set 2 Lift");
    await log(2);
    expect(keyboardIsUp()).toBe(true);
    await expectTypingInto("Load (kg) set 3 Lift");
    await putAway();
    await log(3);
    expect(keyboardIsUp()).toBe(false);
  });

  it.each([
    { after: "the logged set's Set Type changes", act: () => choose(1, "Warm-up") },
    { after: "it changes back", act: async () => (await choose(1, "Warm-up"), choose(1, "Working")) },
    { after: "the logged set is deleted", act: () => del(1) },
    { after: "the deletion is undone", act: async () => (await del(1), press("Undo")) },
    { after: "a row is added", act: () => press("Add set Lift") },
    { after: "another row's Set Type changes", act: () => choose(2, "Drop") },
    { after: "the Exercise is skipped", act: async () => (await press("Options Lift"), press("Skip Lift")) },
  ])("is not given again after $after", async ({ act: change }) => {
    await three();
    await log(1);
    await putAway();
    await change();
    await settle();
    expect(focusedField()).toBeNull();
    expect(keyboardIsUp()).toBe(false);
  });

  it.each([
    { how: "skipped", act: async () => (await press("Options Lift"), press("Skip Lift")) },
    {
      how: "moved below another",
      act: async () => {
        await press("Options Lift");
        await press("Reorder Lift");
        await fireEvent(screen.getByLabelText("Reorder Lift"), "accessibilityAction", { nativeEvent: { actionName: "increment" } });
      },
    },
  ])("is not given to another Exercise once the one logged is $how", async ({ act: change }) => {
    await openLift({ sets: null, other: true });
    await fill([1, "31", "1"]);
    await log(1);
    await putAway();
    await change();
    await settle();
    expect(focusedField()).toBeNull();
  });

  it("is not saved up for later when the last prescribed set is logged", async () => {
    await openLift({ sets: 1 });
    await fill([1, "31", "1"]);
    await log(1);
    await press("Add set Lift");
    await settle();
    expect(focusedField()).toBeNull();
  });

  it("goes to the other member of a Superset", async () => {
    await openLift({ superset: true });
    await fill([1, "31", "1"]);
    await log(1);
    expect(keyboardIsUp()).toBe(false);
    await typeOnKeyboard("77");
    expect(field("Load (kg) set 1 Other")).toHaveDisplayValue("77");
  });

  it("goes to the other side of a unilateral set", async () => {
    await openLift({ unilateral: true });
    await fill([1, "31", "1"]);
    await log(1);
    expect(keyboardIsUp()).toBe(false);
    expect(screen.getByRole("button", { name: "Options set 2 Lift" })).toHaveTextContent("1 R", { exact: true });
    await expectTypingInto("Load (kg) set 2 Lift");
  });
});

describe("the same rules in other places", () => {
  it("undoes only the last deletion, leaving each other row where it was", async () => {
    await three();
    await press("Log set 1 Lift");
    await press("Log set 3 Lift");
    await del(1);
    await del(2);
    await press("Undo");
    // The set deleted first stays deleted; its place is made up for at the end.
    expect(rowCount()).toBe(3);
    expectTable(["1 32×2", "2 33×3 ✓", "3 33×3"]);
  });

  it("gives an added side the turn after the last row that reads, not after a deleted one", async () => {
    await openLift({ unilateral: true, sets: 1 });
    await fill([2, "31", "1"]);
    await press("Log set 2 Lift");
    await del(2);
    await press("Add set Lift");
    // Left is still to log, then the right made up for, then the added one.
    expect(rowCount()).toBe(3);
    for (const [i, label] of ["1 L", "1 R", "2 L"].entries()) {
      expect(screen.getByRole("button", { name: `Options set ${i + 1} Lift` })).toHaveTextContent(label, { exact: true });
    }
  });

  it("removes one of two added warm-ups and leaves the other with what was typed", async () => {
    await openLift({ sets: 1 });
    await press("Add set Lift");
    await press("Add set Lift");
    await choose(2, "Warm-up");
    await choose(3, "Warm-up");
    await fill([3, "15", "5"]);
    await remove(2);
    expect(rowCount()).toBe(2);
    expectTable(["1 ×", "W 15×5"]);
  });

  it("keeps a logged added warm-up the only one through its deletion and undo", async () => {
    await openLift({ sets: 1 });
    await press("Add set Lift");
    await choose(2, "Warm-up");
    await fill([2, "15", "5"]);
    await press("Log set 2 Lift");
    await del(2);
    expectTable(["1 ×"]);
    await press("Undo");
    expect(rowCount()).toBe(2);
    expectTable(["1 ×", "W 15×5 ✓"]);
  });

  it("keeps an added set added when its Set Type goes to warm-up and back", async () => {
    await openLift({ sets: 1 });
    await press("Add set Lift");
    await choose(2, "Warm-up");
    await choose(2, "Working");
    expect(rowCount()).toBe(2);
    expect(await offersRemove(2)).toBe(true);
    expect(await offersRemove(1)).toBe(false);
  });
});

describe("last time's set of a unilateral Exercise", () => {
  /** What each row's Last cell reads. */
  const expectLast = (texts: string[]) => {
    const shown = screen.getAllByTestId("previous-set");
    expect(shown).toHaveLength(texts.length);
    for (const [i, text] of texts.entries()) expect(shown[i]).toHaveTextContent(text, { exact: true });
  };

  it.each<{ loadType: LoadType; loadKg: number | null; same: string; other: string }>([
    { loadType: "external", loadKg: 20, same: "20 × 8", other: "20 × 8, left" },
    { loadType: "bodyweight", loadKg: null, same: "8 reps", other: "8 reps, left" },
    { loadType: "bodyweight", loadKg: 5, same: "+5 × 8", other: "+5 × 8, left" },
    { loadType: "assisted", loadKg: 10, same: "−10 × 8", other: "−10 × 8, left" },
    { loadType: "time", loadKg: null, same: "8 s", other: "8 s, left" },
  ])(
    "leaves out the side of the set beside it, and names the other in a word: $loadType, $loadKg kg",
    async ({ loadType, loadKg, same, other }) => {
      await openLift({
        loadType,
        unilateral: true,
        sets: 1,
        history: [
          [loadKg, 8],
          [loadKg, 8],
        ],
      });
      expectLast([same, same]);
      await choose(1, "Right");
      // The first Hard Set last time was the left's, and this row is now the right's.
      expect(screen.getAllByTestId("previous-set")[0]).toHaveTextContent(other, { exact: true });
      // A screen reader hears the side, and the rest of the set, in words.
      expect(screen.getByRole("button", { name: /^Previous set 1 Lift: .* · left$/ })).toBeTruthy();
    },
  );

  it("names the other side of a set already logged, over how it compares", async () => {
    await openLift({
      unilateral: true,
      sets: 1,
      history: [
        [20, 8],
        [20, 8],
      ],
    });
    await choose(1, "Right");
    await press("Log set 1 Lift");
    expect(screen.getAllByTestId("previous-set")[0]).toHaveTextContent("20 × 8, left+1 rep", { exact: true });
  });

  it.each([
    { unilateral: true, shown: ["8 reps", "8 reps"] },
    // Of an Exercise no longer done a side at a time no set beside it says a side.
    { unilateral: false, shown: ["8 reps, left", "8 reps, right"] },
  ])("names it under another Load Type too, unilateral now: $unilateral", async ({ unilateral, shown }) => {
    const { api, sessionId } = await openLift({
      loadType: "bodyweight",
      unilateral: true,
      sets: 1,
      history: [
        [null, 8],
        [null, 8],
      ],
    });
    await screen.unmount();
    api.discardSession(sessionId);
    api.updateExercise("Lift", { ...api.getExercise("Lift")!, loadType: "external", unilateral });
    const session = api.startSession();
    api.addSessionExercise(session.id, "Lift");
    await show(api, session.id);
    expect(screen.getAllByTestId("previous-set")).toHaveLength(shown.length);
    expectLast(shown);
  });
});
