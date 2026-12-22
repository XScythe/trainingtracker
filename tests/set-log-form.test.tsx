import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { SaveSetLogButton, SetLogForm, type SetDraft, type SetLogEdit } from "../src/components/SetLogForm";
import type { SetLog, SetLogEntry } from "../src/data/sessions";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { measureFor, measured } from "../src/domain/set-prescription";
import { kgToDisplay, type WeightUnit, kg } from "../src/domain/units";

/** Loads whose display to one decimal differs from them, in kg and in lb. */
const AWKWARD_KG = [62.55, 60, 22.68, 0.04, 100.249, 1.25, 7.5, 0];
const WITH_LOAD: readonly LoadType[] = ["external", "bodyweight", "assisted", "time"];

/** What a test says differently of the logged set, its amount a plain number of what its Load Type counts. */
type Overrides = Partial<Omit<SetLog, "measure" | "amount">> & { amount?: number };

const logOf = (loadKg: number | null, { amount = 8, ...overrides }: Overrides = {}, loadType: LoadType = "external"): SetLog => ({
  id: "log-1",
  place: 0,
  setType: "working",
  ...measured(measureFor(loadType), { amount }),
  loadKg: loadKg === null ? null : kg(loadKg),
  rir: null,
  side: null,
  note: null,
  recordedAt: 1,
  ...overrides,
});

/** The edit of one Set Log as the screen holds it: the fields and, apart from them, Save. */
function Editor({ onSave, ...edit }: Omit<SetLogEdit, "name" | "unilateral" | "typed"> & { onSave: (entry: SetLogEntry) => void }) {
  const [typed, setTyped] = useState<Partial<SetDraft>>({});
  const held = { ...edit, name: "x", unilateral: false, typed };
  return (
    <>
      <SetLogForm {...held} onType={(changes) => setTyped((before) => ({ ...before, ...changes }))} />
      <SaveSetLogButton {...held} onSave={onSave} />
    </>
  );
}

const editing = async (loadType: LoadType, unit: WeightUnit, log: SetLog) => {
  const onSubmit = jest.fn<void, [SetLogEntry]>();
  await render(<Editor loadType={loadType} unit={unit} initial={log} onSave={onSubmit} />);
  return onSubmit;
};

const save = async (onSubmit: jest.Mock<void, [SetLogEntry]>) => {
  await fireEvent.press(screen.getByRole("button", { name: "Save x" }));
  return onSubmit.mock.calls[0][0];
};

describe("saving an edited Set Log", () => {
  it("keeps the saved load exactly when the load field is left alone, whatever the Load Type, unit or load", async () => {
    for (const loadType of WITH_LOAD) {
      for (const unit of ["kg", "lb"] as const) {
        for (const loadKg of AWKWARD_KG) {
          const onSubmit = await editing(loadType, unit, logOf(loadKg, {}, loadType));
          // Only the RIR is edited: the load that was saved goes back unchanged.
          await fireEvent.press(screen.getByRole("radio", { name: "RIR 2 x" }));
          expect({ loadType, unit, loadKg, saved: (await save(onSubmit)).loadKg }).toEqual({ loadType, unit, loadKg, saved: loadKg });
          await screen.unmount();
        }
      }
    }
  });

  it("keeps a missing load missing for the Load Types that may have none", async () => {
    for (const loadType of ["bodyweight", "assisted", "time"] as const) {
      const onSubmit = await editing(loadType, "lb", logOf(null, {}, loadType));
      expect((await save(onSubmit)).loadKg).toBeNull();
      await screen.unmount();
    }
  });

  it("keeps a distance Set Log's amount exactly", async () => {
    const onSubmit = await editing("distance", "kg", logOf(null, { amount: 5.123456 }, "distance"));
    expect(await save(onSubmit)).toMatchObject({ amount: 5.123456, loadKg: null });
  });

  it("keeps a load saved on a distance Set Log, which has no load field to change it with", async () => {
    for (const unit of ["kg", "lb"] as const) {
      const onSubmit = await editing("distance", unit, logOf(22.68, { amount: 2 }, "distance"));
      expect((await save(onSubmit)).loadKg).toBe(22.68);
      await screen.unmount();
    }
  });

  it("converts a load that was typed, in the unit shown", async () => {
    const onSubmit = await editing("external", "lb", logOf(60));
    await fireEvent.changeText(screen.getByLabelText("Load (lb) x"), "135");
    expect((await save(onSubmit)).loadKg).toBeCloseTo(61.2349, 3);
    await screen.unmount();
    const kgForm = await editing("external", "kg", logOf(60));
    await fireEvent.changeText(screen.getByLabelText("Load (kg) x"), "62.55");
    expect((await save(kgForm)).loadKg).toBe(62.55);
  });

  it("keeps the saved load when the field is typed over and put back to what it showed", async () => {
    const onSubmit = await editing("external", "lb", logOf(62.55));
    const shown = String(Math.round(kgToDisplay(kg(62.55), "lb") * 10) / 10);
    await fireEvent.changeText(screen.getByLabelText("Load (lb) x"), "1");
    await fireEvent.changeText(screen.getByLabelText("Load (lb) x"), shown);
    expect((await save(onSubmit)).loadKg).toBe(62.55);
  });

  it("follows a unit switch while it is open: an untouched load is still the saved one", async () => {
    const onSubmit = jest.fn<void, [SetLogEntry]>();
    const form = (unit: WeightUnit) => <Editor loadType="external" unit={unit} initial={logOf(62.55)} onSave={onSubmit} />;
    const { rerender } = await render(form("kg"));
    await rerender(form("lb"));
    expect(screen.getByLabelText("Load (lb) x").props.value).toBe("137.9");
    expect((await save(onSubmit)).loadKg).toBe(62.55);
  });
});
