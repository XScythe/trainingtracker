import { Stack } from "expo-router";
import { act, fireEvent, renderRouter, screen, within } from "expo-router/testing-library";
import type { ReactNode } from "react";
import { Text } from "react-native";
import BodyWeightRoute from "../app/(tabs)/(body)/body-weight";
import EditWeighInRoute from "../app/(tabs)/(body)/weigh-ins/[id]";
import NewWeighInRoute from "../app/(tabs)/(body)/weigh-ins/new";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { createAppDataApi, type AppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { GoalProfile } from "../src/domain/program";
import { displayToKg, kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

jest.setTimeout(60000);
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));

// Skia draws on a native canvas, so the chart library is stood in for: what the chart is given reads as text.
jest.mock("@shopify/react-native-skia", () => ({ useFont: () => ({}) }));
jest.mock("victory-native", () => {
  const { Text: T } = jest.requireActual("react-native");
  return {
    CartesianChart: ({ data }: { data: { day: number; weighIn: number; trend: number | null }[] }) => (
      <>
        {data.map((row, i) => (
          <T key={i} testID="chart-row" className="font-body text-body text-text">
            {`${new Date(row.day * 86_400_000).toISOString().slice(0, 10)}: Weigh-in ${row.weighIn}, trend ${row.trend === null ? "none" : Math.round(row.trend * 100) / 100}`}
          </T>
        ))}
      </>
    ),
    Line: () => null,
    Scatter: () => null,
  };
});

/** Local time on a day of March 2026. */
const at = (day: number, hour = 8) => new Date(2026, 2, day, hour).getTime();
const NOW = at(20, 18);

beforeEach(() => {
  jest.spyOn(Date, "now").mockImplementation(() => NOW);
});
afterEach(() => jest.restoreAllMocks());

const setup = (unit: "kg" | "lb" = "kg") => {
  const api = createAppDataApi(openTestDatabase(), []);
  api.setWeightUnit(unit);
  return api;
};

const openAt = async (api: AppDataApi, url: string) => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  return renderRouter(
    {
      _layout: Layout,
      "body-weight": BodyWeightRoute,
      "weigh-ins/new": NewWeighInRoute,
      "weigh-ins/[id]": EditWeighInRoute,
    },
    { initialUrl: url },
  );
};

const press = (name: string | RegExp) => act(() => fireEvent.press(screen.getByRole("button", { name })));
const type = (label: string, text: string) => act(() => fireEvent.changeText(screen.getByLabelText(label), text));
const chartRows = () => screen.queryAllByTestId("chart-row").map((row) => within(row));
const expectChart = (rows: string[]) => {
  expect(chartRows()).toHaveLength(rows.length);
  for (const [i, text] of rows.entries()) expect(screen.getAllByTestId("chart-row")[i]).toHaveTextContent(text, { exact: true });
};

describe("recording a Weigh-in from the Body tab", () => {
  it("takes two taps: open it, then save the typed weight, which is on the chart", async () => {
    const api = setup();
    await openAt(api, "/body-weight");
    await press("Record Weigh-in");
    expect(screen.getByTestId("weigh-in-date")).toHaveTextContent(/Today$/);
    // That the keyboard is already on the weight field only a device can show: `.maestro/weigh-in.yaml` types without tapping it.
    expect(screen.getByLabelText("Weight (kg)")).toHaveDisplayValue("");
    expect(screen.getByRole("button", { name: "Save Weigh-in" })).toBeDisabled();
    await type("Weight (kg)", "80.4");
    await press("Save Weigh-in");
    expect(api.listWeighIns()).toMatchObject([{ weightKg: 80.4, recordedAt: NOW }]);
    expect(screen).toHavePathname("/body-weight");
    expectChart(["2026-03-20: Weigh-in 80.4, trend 80.4"]);
  });

  it("saves from the keyboard's done key too", async () => {
    const api = setup();
    await openAt(api, "/weigh-ins/new");
    await type("Weight (kg)", "80");
    await act(() => fireEvent(screen.getByLabelText("Weight (kg)"), "submitEditing"));
    expect(api.listWeighIns()).toMatchObject([{ weightKg: 80 }]);
  });

  it("takes the weight in the user's unit and stores it in kg", async () => {
    const api = setup("lb");
    await openAt(api, "/weigh-ins/new");
    await type("Weight (lb)", "180");
    await press("Save Weigh-in");
    expect(api.listWeighIns()[0].weightKg).toBeCloseTo(81.65, 2);
    expectChart(["2026-03-20: Weigh-in 180, trend 180"]);
  });

  it("dates it on an earlier day when asked", async () => {
    const api = setup();
    await openAt(api, "/weigh-ins/new");
    await type("Weight (kg)", "80");
    await press("Date Friday 20 March 2026");
    await press("Wednesday 18 March 2026");
    await press("Save Weigh-in");
    expect(api.listWeighIns()).toMatchObject([{ recordedAt: at(18, 12) }]);
  });

  it("steps the date by a day, never past today", async () => {
    await openAt(setup(), "/weigh-ins/new");
    const date = () => screen.getByTestId("weigh-in-date");
    expect(screen.getByRole("button", { name: "Day after" })).toBeDisabled();
    await press("Day before");
    await press("Day before");
    expect(date()).toHaveTextContent(/Wed, 18 Mar 2026$/);
    await press("Day after");
    expect(date()).toHaveTextContent(/Thu, 19 Mar 2026$/);
    await press("Day after");
    expect(date()).toHaveTextContent(/Today$/);
  });

  it("offers the days of any month up to today", async () => {
    const api = setup();
    await openAt(api, "/weigh-ins/new");
    await type("Weight (kg)", "80");
    await press("Date Friday 20 March 2026");
    expect(screen.getByText("March 2026")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Friday 20 March 2026", selected: true })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Saturday 21 March 2026" })).toBeNull();
    expect(screen.getByRole("button", { name: "Month after" })).toBeDisabled();
    await press("Month before");
    await press("Saturday 28 February 2026");
    await press("Save Weigh-in");
    expect(api.listWeighIns()).toMatchObject([{ recordedAt: new Date(2026, 1, 28, 12).getTime() }]);
  });

  it("cannot be saved without a weight", async () => {
    const api = setup();
    await openAt(api, "/weigh-ins/new");
    const save = () => screen.getByRole("button", { name: "Save Weigh-in" });
    expect(save()).toBeDisabled();
    await type("Weight (kg)", "80");
    expect(save()).toBeEnabled();
  });

  // The field hands over what is typed, unclamped: the form judges it.
  it.each(["-80", "80..4", "8", "0", "500.1"])("is refused with %s typed as the weight, and says why", async (typed) => {
    const api = setup();
    await openAt(api, "/weigh-ins/new");
    await type("Weight (kg)", typed);
    const why = "Enter a weight from 20 to 500 kg.";
    expect(screen.queryByText(why)).toBeNull();
    await press("Save Weigh-in");
    expect(screen.getByText(why)).toBeTruthy();
    expect(api.listWeighIns()).toEqual([]);
    await type("Weight (kg)", "80");
    expect(screen.queryByText(why)).toBeNull();
  });

  it("takes a decimal comma", async () => {
    const api = setup();
    await openAt(api, "/weigh-ins/new");
    await type("Weight (kg)", "80,4");
    await press("Save Weigh-in");
    expect(api.listWeighIns()).toMatchObject([{ weightKg: 80.4 }]);
  });

  it("shows the Weigh-in before it, to type against", async () => {
    const api = setup();
    api.addWeighIn({ weightKg: kg(79.5), recordedAt: at(18) });
    await openAt(api, "/weigh-ins/new");
    expect(screen.getByLabelText("Last Weigh-in: 79.5 kg on Wed, 18 Mar 2026")).toBeTruthy();
    // The steppers count from it.
    await press("Increase Weight (kg)");
    expect(screen.getByLabelText("Weight (kg)")).toHaveDisplayValue("79.6");
    expect(textProblems()).toEqual([]);
  });
});

describe("body weight screen", () => {
  it("says there is nothing yet and offers to record the first Weigh-in", async () => {
    await openAt(setup(), "/body-weight");
    expect(screen.getByText("No Weigh-ins yet")).toBeTruthy();
    expect(screen.queryByTestId("weight-chart")).toBeNull();
    expect(textProblems()).toEqual([]);
    await press("Record Weigh-in");
    expect(screen).toHavePathname("/weigh-ins/new");
  });

  it("charts every Weigh-in with the Trend Weight on the latest of each day", async () => {
    const api = setup();
    api.addWeighIn({ weightKg: kg(80), recordedAt: at(10) });
    api.addWeighIn({ weightKg: kg(83), recordedAt: at(12, 7) });
    api.addWeighIn({ weightKg: kg(82), recordedAt: at(12, 21) });
    await openAt(api, "/body-weight");
    expectChart(["2026-03-10: Weigh-in 80, trend 80", "2026-03-12: Weigh-in 83, trend none", "2026-03-12: Weigh-in 82, trend 81"]);
    expect(screen.getByLabelText("Body weight chart: 3 Weigh-ins from 10 Mar 2026 to 12 Mar 2026, with Trend Weight")).toBeTruthy();
  });

  it("puts the Trend Weight of Weigh-ins saved for the same time on the one saved later", async () => {
    const api = setup();
    api.addWeighIn({ weightKg: kg(80), recordedAt: at(12) });
    api.addWeighIn({ weightKg: kg(81), recordedAt: at(12) });
    await openAt(api, "/body-weight");
    expectChart(["2026-03-12: Weigh-in 80, trend none", "2026-03-12: Weigh-in 81, trend 81"]);
    expect(screen.getByLabelText("Trend Weight 81 kg")).toBeTruthy();
  });

  it("names the two signs of the chart for the eye alone, as the chart's own label says them", async () => {
    const api = setup();
    for (const day of [11, 12]) api.addWeighIn({ weightKg: kg(80), recordedAt: at(day) });
    await openAt(api, "/body-weight");
    // The other of each is the number's label and the list's heading.
    for (const name of ["Trend Weight", "Weigh-ins"]) {
      expect(screen.getAllByText(name, { includeHiddenElements: true }).length).toBe(screen.getAllByText(name).length + 1);
    }
  });

  it("opens a Weigh-in with what was saved, ready to be saved again", async () => {
    const api = setup();
    const added = api.addWeighIn({ weightKg: kg(80), recordedAt: at(10) });
    await openAt(api, `/weigh-ins/${added.id}`);
    expect(screen.getByLabelText("Weight (kg)")).toHaveDisplayValue("80");
    expect(screen.getByTestId("weigh-in-date")).toHaveTextContent(/Tue, 10 Mar 2026$/);
    expect(screen.getByRole("button", { name: "Save Weigh-in" })).toBeEnabled();
  });

  it("shows the Trend Weight and its weekly change in the user's unit", async () => {
    const clock = jest.spyOn(Date, "now").mockReturnValue(at(9));
    const api = setup("lb");
    api.addWeighIn({ weightKg: displayToKg(180, "lb"), recordedAt: at(1) });
    api.addWeighIn({ weightKg: displayToKg(178.5, "lb"), recordedAt: at(8) });
    await openAt(api, "/body-weight");
    expect(screen.getByLabelText("Trend Weight 178.5 lb")).toBeTruthy();
    expect(screen.getByTestId("weekly-change")).toHaveTextContent("-1.5 lb per week");
    expect(textProblems()).toEqual([]);
    clock.mockRestore();
  });

  it("says the weekly change needs more days while the Weigh-ins span less than 7", async () => {
    const api = setup();
    api.addWeighIn({ weightKg: kg(80), recordedAt: at(14) });
    api.addWeighIn({ weightKg: kg(81), recordedAt: at(20) });
    await openAt(api, "/body-weight");
    expect(screen.getByTestId("weekly-change")).toHaveAccessibleName("Shown once your Weigh-ins span 7 days, from Sat 21 Mar.");
  });

  it("lists the Weigh-ins newest first, each opening to be changed", async () => {
    const api = setup();
    api.addWeighIn({ weightKg: kg(80), recordedAt: at(10) });
    api.addWeighIn({ weightKg: kg(81), recordedAt: at(11) });
    await openAt(api, "/body-weight");
    const rows = screen.getAllByRole("button", { name: /kg Weigh-in/ }).map((row) => row.props.accessibilityLabel);
    expect(rows).toEqual(["81 kg Weigh-in of Wed, 11 Mar 2026", "80 kg Weigh-in of Tue, 10 Mar 2026"]);
    await press("80 kg Weigh-in of Tue, 10 Mar 2026");
    expect(screen.getByLabelText("Weight (kg)")).toHaveDisplayValue("80");
    await type("Weight (kg)", "80.6");
    await press("Save Weigh-in");
    expect(screen).toHavePathname("/body-weight");
    expect(screen.getByRole("button", { name: "80.6 kg Weigh-in of Tue, 10 Mar 2026" })).toBeTruthy();
    expect(api.listWeighIns().map((w) => [w.weightKg, w.recordedAt])).toEqual([
      [80.6, at(10)],
      [81, at(11)],
    ]);
  });

  it("keeps a Weigh-in saved unchanged exactly, even one that does not survive the trip through lb", async () => {
    const api = setup("lb");
    const added = api.addWeighIn({ weightKg: kg(80), recordedAt: at(10, 7) });
    await openAt(api, `/weigh-ins/${added.id}`);
    await press("Save Weigh-in");
    expect(api.getWeighIn(added.id)).toEqual(added);
  });

  it("deletes a Weigh-in only after asking", async () => {
    const api = setup();
    const added = api.addWeighIn({ weightKg: kg(80), recordedAt: at(10) });
    await openAt(api, "/body-weight");
    await press("80 kg Weigh-in of Tue, 10 Mar 2026");
    await press("Delete Weigh-in");
    expect(screen.getByText("80 kg, Tue, 10 Mar 2026. This cannot be undone.")).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Keep Weigh-in of 80 kg");
    expect(api.listWeighIns()).toEqual([added]);
    await press("Delete Weigh-in");
    await press("Delete Weigh-in of 80 kg");
    expect(api.listWeighIns()).toEqual([]);
    expect(screen.getByText("No Weigh-ins yet")).toBeTruthy();
  });

  it("reports a Weigh-in that is not there", async () => {
    await openAt(setup(), "/weigh-ins/nope");
    expect(screen.getByText("Weigh-in not found")).toBeTruthy();
  });
});

describe("onboarding's first Weigh-in", () => {
  const onboard = async (api: AppDataApi, children: ReactNode = <Text>Home</Text>) => {
    // Chosen at the steps before; the step after the Weigh-in suggests a Program from them.
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("beginner");
    await renderRouter({
      index: () => (
        <AppDataProvider api={api}>
          <GymProfileGate>{children}</GymProfileGate>
        </AppDataProvider>
      ),
    });
    await press("Commercial gym");
  };

  it("is offered after the Gym Profile and can be skipped", async () => {
    const api = setup();
    await onboard(api);
    expect(screen.getByText("Your first Weigh-in")).toBeTruthy();
    expect(screen.queryByText("Home")).toBeNull();
    expect(textProblems()).toEqual([]);
    await press("Skip");
    expect(screen.getByRole("header", { name: "Starter Program" })).toBeTruthy();
    await press("Skip");
    expect(screen.getByText("Home")).toBeTruthy();
    expect(api.listWeighIns()).toEqual([]);
  });

  it("starts empty and dated today, with nothing to save until a weight is typed", async () => {
    await onboard(setup());
    expect(screen.getByLabelText("Weight (kg)")).toHaveDisplayValue("");
    expect(screen.getByTestId("weigh-in-date")).toHaveTextContent(/Today$/);
    expect(screen.getByRole("button", { name: "Save Weigh-in" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Skip" })).toBeEnabled();
  });

  it("records the Weigh-in entered, in the user's unit, and goes on", async () => {
    const api = setup("lb");
    await onboard(api);
    await type("Weight (lb)", "180");
    await press("Save Weigh-in");
    expect(screen.getByRole("header", { name: "Starter Program" })).toBeTruthy();
    expect(api.listWeighIns()[0].weightKg).toBeCloseTo(81.65, 2);
  });

  it("is not asked again once it was answered", async () => {
    const api = setup();
    await onboard(api);
    await press("Skip");
    await press("Skip");
    // Two routers at once warn.
    await screen.unmount();
    await renderRouter({
      index: () => (
        <AppDataProvider api={api}>
          <GymProfileGate>
            <Text>Home again</Text>
          </GymProfileGate>
        </AppDataProvider>
      ),
    });
    expect(screen.getByText("Home again")).toBeTruthy();
    expect(screen.queryByText("Your first Weigh-in")).toBeNull();
  });
});

describe("the Goal Profile's weekly change on the body weight screen", () => {
  // The day after the last Weigh-in, which is then recent.
  beforeEach(() => void jest.spyOn(Date, "now").mockReturnValue(at(9)));
  afterEach(() => jest.restoreAllMocks());

  it("says nothing of now once the last Weigh-in is more than a week old", async () => {
    jest.spyOn(Date, "now").mockReturnValue(at(16));
    await openAt(
      withWeighIns([
        [1, 80],
        [8, 80.4],
      ]),
      "/body-weight",
    );
    expect(screen.getByTestId("weekly-change")).toHaveAccessibleName("Shown again after your next Weigh-in.");
    expect(screen.queryByTestId("weekly-rate")).toBeNull();
  });

  const withWeighIns = (weightsOnDays: [day: number, weightKg: number][], goal: GoalProfile = "Hypertrophy") => {
    const api = setup();
    api.setGoalProfile(goal);
    api.setTrainingExperience("intermediate");
    for (const [day, weightKg] of weightsOnDays) api.addWeighIn({ weightKg: kg(weightKg), recordedAt: at(day) });
    return api;
  };

  it("shows the range, and where this week's change stands in it", async () => {
    await openAt(
      withWeighIns([
        [1, 80],
        [8, 80.4],
      ]),
      "/body-weight",
    );
    expect(screen.getByTestId("weekly-change")).toHaveTextContent("+0.4 kg per week", { exact: true });
    // 0.4975%, just inside the upper end, so not read as the end itself.
    expect(screen.getByTestId("weekly-rate")).toHaveTextContent("+0.498% of body weight per week: within the target range", {
      exact: true,
    });
    expect(screen.getByLabelText("Hypertrophy target: +0.25% to +0.5% per week")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("says when the change is below or above the range", async () => {
    await openAt(
      withWeighIns(
        [
          [1, 80],
          [8, 78],
        ],
        "Fat Loss",
      ),
      "/body-weight",
    );
    expect(screen.getByTestId("weekly-rate")).toHaveTextContent("-2.56% of body weight per week: below the target range", {
      exact: true,
    });
    expect(screen.getByLabelText("Fat Loss target: -0.75% to -0.5% per week")).toBeTruthy();
  });

  it("says that the ends of a maintenance range are outside it", async () => {
    await openAt(
      withWeighIns(
        [
          [1, 80],
          [8, 81],
        ],
        "General Fitness",
      ),
      "/body-weight",
    );
    expect(screen.getByTestId("weekly-rate")).toHaveTextContent("+1.23% of body weight per week: above the target range", {
      exact: true,
    });
    expect(screen.getByLabelText("General Fitness target: between -0.25% and +0.25% per week")).toBeTruthy();
  });

  it.each([
    [80, 80.2, "General Fitness", "+0.249% of body weight per week: within the target range"],
    [80, 79.8, "General Fitness", "-0.251% of body weight per week: below the target range"],
    [79.8, 80, "General Fitness", "+0.25% of body weight per week: above the target range"],
    [80, 80.201, "Strength", "+0.251% of body weight per week: above the target range"],
    [80, 79.999, "Strength", "-0.001% of body weight per week: below the target range"],
  ] as const)("tells a rate beside an end from the end itself: %s kg then %s kg for %s", async (first, then, goal, text) => {
    await openAt(
      withWeighIns(
        [
          [1, first],
          [8, then],
        ],
        goal,
      ),
      "/body-weight",
    );
    expect(screen.getByTestId("weekly-rate")).toHaveTextContent(text, { exact: true });
  });

  it("shows the range, with nothing to judge, before there is a weekly change", async () => {
    await openAt(withWeighIns([[1, 80]]), "/body-weight");
    expect(screen.getByLabelText("Hypertrophy target: +0.25% to +0.5% per week")).toBeTruthy();
    expect(screen.queryByTestId("weekly-rate")).toBeNull();
  });

  it("shows no range while no Goal Profile is chosen", async () => {
    await openAt(setup(), "/body-weight");
    expect(screen.queryByText(/target/)).toBeNull();
  });
});
