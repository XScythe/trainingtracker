import { act, fireEvent, screen } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { choose, field, fill, openLift, press, type } from "./support/set-rows";

/** What leaving the screen runs: the cleanup of the screen's focus effect. */
let mockLeave: (() => void) | undefined;
jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void | (() => void)) =>
    jest.requireActual("react").useEffect(() => {
      const cleanup = effect();
      mockLeave = cleanup ?? undefined;
      return cleanup;
    }, [effect]),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: "light" } }));
jest.mock("../src/notifications/rest-notification", () => ({
  alertRestOver: jest.fn(async () => undefined),
  canAlertOnTime: jest.fn(async () => true),
  cancelRestEnd: jest.fn(async () => undefined),
  requestExactAlarmAccess: jest.fn(async () => undefined),
  scheduleRestEnd: jest.fn(async () => undefined),
}));
jest.setTimeout(60000);

/** Every numeric field of a logged row, by Load Type: what is saved, a valid keystroke on the way, and an invalid end. */
const FIELDS: { loadType: LoadType; label: string; key: "loadKg" | "amount"; saved: number; typed: string; invalid: string }[] = [
  { loadType: "external", label: "Load (kg)", key: "loadKg", saved: 20, typed: "2", invalid: "" },
  { loadType: "external", label: "Reps", key: "amount", saved: 8, typed: "2", invalid: "" },
  { loadType: "bodyweight", label: "Added load (kg)", key: "loadKg", saved: 20, typed: "2", invalid: "2.." },
  { loadType: "bodyweight", label: "Reps", key: "amount", saved: 8, typed: "2", invalid: "" },
  { loadType: "assisted", label: "Assistance (kg)", key: "loadKg", saved: 20, typed: "2", invalid: "2.." },
  { loadType: "assisted", label: "Reps", key: "amount", saved: 8, typed: "2", invalid: "" },
  { loadType: "time", label: "Load (kg)", key: "loadKg", saved: 20, typed: "2", invalid: "2.." },
  { loadType: "time", label: "Seconds", key: "amount", saved: 8, typed: "2", invalid: "" },
  { loadType: "distance", label: "Distance (km)", key: "amount", saved: 1, typed: "2", invalid: "" },
];

const logged = async (loadType: LoadType) => {
  const opened = await openLift({ loadType, done: 1 });
  const saved = () => opened.api.getSession(opened.sessionId)!.exercises[0].setLogs[0];
  return { ...opened, saved };
};

describe.each(FIELDS)("the $label of a logged $loadType set", ({ loadType, label, key, saved: before, typed, invalid }) => {
  const name = `${label} set 1 Lift`;

  it("keeps the saved value when an edit ends invalid", async () => {
    const { saved } = await logged(loadType);
    await type(name, typed);
    expect(saved()[key]).toBe(before);
    await type(name, invalid);
    expect(saved()[key]).toBe(before);
    await fireEvent(field(name), "blur");
    expect(saved()[key]).toBe(before);
    expect(field(name)).toHaveDisplayValue(String(before));
  });

  it("saves a valid edit once the field is left", async () => {
    const { saved } = await logged(loadType);
    await type(name, "3");
    expect(saved()[key]).toBe(before);
    await fireEvent(field(name), "blur");
    expect(saved()[key]).toBe(3);
    expect(field(name)).toHaveDisplayValue("3");
  });
});

/** Stands in for the app's state changes; returns what sends one. */
const appState = () => {
  let change: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
    change.push(listener as (state: AppStateStatus) => void);
    return { remove: () => (change = change.filter((l) => l !== listener)) } as never;
  });
  return (state: AppStateStatus) => {
    for (const listener of change) listener(state);
  };
};

describe("a finished edit that never left its field", () => {
  afterEach(() => jest.restoreAllMocks());

  it.each<{ when: string; leave: () => unknown }>([
    { when: "Finish Session is tapped", leave: () => press("Finish Session") },
    { when: "the Exercise's sheet opens", leave: () => press("Options Lift") },
    { when: "the set's sheet opens", leave: () => press("Options set 1 Lift") },
    { when: "another set is logged", leave: () => press("Log set 2 Lift") },
    { when: "the screen is left", leave: () => act(() => mockLeave!()) },
    { when: "the screen goes away", leave: () => screen.unmount() },
  ])("is saved when $when", async ({ leave }) => {
    const { saved } = await logged("external");
    await fill([2, "30", "5"]);
    await type("Reps set 1 Lift", "12");
    await leave();
    expect(saved().amount).toBe(12);
  });

  it("is saved when the app goes to the background", async () => {
    const change = appState();
    const { saved } = await logged("external");
    await type("Reps set 1 Lift", "12");
    await act(() => change("background"));
    expect(saved().amount).toBe(12);
  });

  it.each<{ when: string; leave: () => unknown }>([
    { when: "Finish Session is tapped", leave: () => press("Finish Session") },
    { when: "the screen goes away", leave: () => screen.unmount() },
    { when: "the screen is left", leave: () => act(() => mockLeave!()) },
    { when: "the set's sheet opens", leave: () => press("Options set 1 Lift") },
    { when: "another set is logged", leave: () => press("Log set 2 Lift") },
  ])("is not saved when invalid and $when", async ({ leave }) => {
    const { saved } = await logged("external");
    await fill([2, "30", "5"]);
    await type("Reps set 1 Lift", "2");
    await type("Reps set 1 Lift", "");
    await leave();
    expect(saved().amount).toBe(8);
  });

  it("keeps the other field's saved edit when this one ends invalid", async () => {
    const { saved } = await logged("external");
    await type("Load (kg) set 1 Lift", "25");
    await fireEvent(field("Load (kg) set 1 Lift"), "blur");
    await type("Reps set 1 Lift", "1");
    await type("Reps set 1 Lift", "1.5");
    await fireEvent(field("Reps set 1 Lift"), "blur");
    expect(saved()).toMatchObject({ loadKg: 25, amount: 8 });
  });

  it("keeps the deleted set's finished edit through the undo", async () => {
    const { saved } = await logged("external");
    await type("Reps set 1 Lift", "12");
    await press("Options set 1 Lift");
    await press("Delete set 1 Lift");
    await press("Undo");
    expect(saved().amount).toBe(12);
  });

  it("fills the next set from the edit, as it will be saved", async () => {
    await logged("external");
    await type("Reps set 1 Lift", "12");
    expect(field("Reps set 2 Lift")).toHaveDisplayValue("12");
    await type("Reps set 1 Lift", "");
    expect(field("Reps set 2 Lift")).toHaveDisplayValue("8");
  });
});

/** A valid edit of a logged row's field, saved by the app going to the background and then coming back. */
const editThenReturn = async (loadType: LoadType, name: string, away: AppStateStatus[] = ["background"]) => {
  const change = appState();
  const opened = await logged(loadType);
  await type(name, "12");
  for (const state of away) await act(() => change(state));
  await act(() => change("active"));
  return { ...opened, change };
};

/** The screen stays in use after the app comes back, so it has to read what the background saved. */
describe.each(FIELDS)("the $label of a logged $loadType set, after the app was in the background", ({ loadType, label, key }) => {
  const name = `${label} set 1 Lift`;
  afterEach(() => jest.restoreAllMocks());

  it("reads the saved value once the field is left", async () => {
    await editThenReturn(loadType, name);
    await fireEvent(field(name), "blur");
    expect(field(name)).toHaveDisplayValue("12");
  });

  it("keeps it when a Set Type is chosen next", async () => {
    const { saved } = await editThenReturn(loadType, name);
    await fireEvent(field(name), "blur");
    await choose(1, "Drop");
    expect(saved()).toMatchObject({ [key]: 12, setType: "drop" });
  });
});

/** Each field with the other one of its row; a distance row has only one. */
const PAIRS = FIELDS.flatMap((edited) =>
  FIELDS.filter((other) => other.loadType === edited.loadType && other.key !== edited.key).map((other) => ({
    loadType: edited.loadType,
    edited,
    other,
  })),
);

describe.each(PAIRS)("a logged $loadType set's $edited.label, then its $other.label", ({ loadType, edited, other }) => {
  afterEach(() => jest.restoreAllMocks());

  it("keeps the edit the background saved", async () => {
    const name = `${edited.label} set 1 Lift`;
    const otherName = `${other.label} set 1 Lift`;
    const { saved } = await editThenReturn(loadType, name);
    await fireEvent(field(name), "blur");
    await type(otherName, "30");
    await fireEvent(field(otherName), "blur");
    expect(saved()).toMatchObject({ [edited.key]: 12, [other.key]: 30 });
  });
});

describe("carrying on after the app was in the background", () => {
  afterEach(() => jest.restoreAllMocks());

  it.each<{ when: string; away: AppStateStatus[] }>([
    { when: "only inactive", away: ["inactive"] },
    { when: "inactive, then in the background", away: ["inactive", "background"] },
  ])("keeps it when the app was $when", async ({ away }) => {
    const { saved } = await editThenReturn("external", "Reps set 1 Lift", away);
    await fireEvent(field("Reps set 1 Lift"), "blur");
    expect(field("Reps set 1 Lift")).toHaveDisplayValue("12");
    expect(saved().amount).toBe(12);
  });

  it("keeps it when the field was not left before the set's sheet chooses an RIR", async () => {
    const { saved } = await editThenReturn("external", "Reps set 1 Lift");
    await choose(1, "RIR 2");
    expect(saved()).toMatchObject({ amount: 12, rir: 2 });
  });

  it("reads what was saved when more typing in the same field ends invalid", async () => {
    const { saved } = await editThenReturn("external", "Reps set 1 Lift");
    await type("Reps set 1 Lift", "");
    await fireEvent(field("Reps set 1 Lift"), "blur");
    expect(field("Reps set 1 Lift")).toHaveDisplayValue("12");
    expect(saved().amount).toBe(12);
  });

  it("keeps both edits when the app goes away twice, once from each field", async () => {
    const { saved, change } = await editThenReturn("external", "Reps set 1 Lift");
    await fireEvent(field("Reps set 1 Lift"), "blur");
    await type("Load (kg) set 1 Lift", "25");
    await act(() => change("background"));
    await act(() => change("active"));
    await fireEvent(field("Load (kg) set 1 Lift"), "blur");
    expect(field("Load (kg) set 1 Lift")).toHaveDisplayValue("25");
    expect(field("Reps set 1 Lift")).toHaveDisplayValue("12");
    expect(saved()).toMatchObject({ loadKg: 25, amount: 12 });
  });

  it("reads it when the field was never left before another set is logged", async () => {
    const { saved } = await editThenReturn("external", "Reps set 1 Lift");
    await press("Log set 2 Lift");
    expect(field("Reps set 1 Lift")).toHaveDisplayValue("12");
    expect(saved().amount).toBe(12);
  });

  it("keeps it when the screen was left and the field is left afterwards", async () => {
    const { saved } = await logged("external");
    await type("Reps set 1 Lift", "12");
    await act(() => mockLeave!());
    await fireEvent(field("Reps set 1 Lift"), "blur");
    await choose(1, "Drop");
    expect(saved()).toMatchObject({ amount: 12, setType: "drop" });
  });
});
