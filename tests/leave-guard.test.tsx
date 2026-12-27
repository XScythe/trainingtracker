import { act, fireEvent, screen } from "@testing-library/react-native";
import { router, Stack } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import { Text } from "react-native";
import EditGymProfileRoute from "../app/(tabs)/(train)/gym-profiles/[id]";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const back = () => act(async () => router.back());

/** The editor of a Gym Profile, or of a new one from a preset, over another screen. */
const open = async (href: string) => {
  const api = createAppDataApi(openTestDatabase(), []);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  await renderRouter({
    _layout: () => (
      <AppDataProvider api={api}>
        <Stack />
      </AppDataProvider>
    ),
    index: () => <Text>Settings</Text>,
    "gym-profiles/[id]": EditGymProfileRoute,
  });
  await act(async () => router.push(href.replace(":id", String(api.listGymProfiles()[0].id))));
  return api;
};

describe("leaving a form with changes", () => {
  it("asks first, and keeps what was typed until told to discard it", async () => {
    const api = await open("/gym-profiles/:id");
    await fireEvent.changeText(screen.getByLabelText("Name"), "Garage");
    await back();
    expect(screen.getByText("Discard changes?")).toBeTruthy();
    await press("Keep editing");
    expect(screen.getByLabelText("Name")).toHaveDisplayValue("Garage");
    await back();
    await press("Discard changes");
    expect(screen).toHavePathname("/");
    expect(api.listGymProfiles()).toMatchObject([{ name: "Commercial gym" }]);
  });

  it("asks nothing without a change, or once it is saved", async () => {
    const api = await open("/gym-profiles/:id");
    await back();
    expect(screen).toHavePathname("/");
    await act(async () => router.push(`/gym-profiles/${api.listGymProfiles()[0].id}`));
    await press("Decrease 20 kg plate pairs");
    await press("Save");
    expect(screen).toHavePathname("/");
    expect(api.listGymProfiles()[0].plates).toContainEqual({ weightKg: 20, pairs: 1 });
  });

  it("makes a new Gym Profile only once it is saved", async () => {
    const api = await open("/gym-profiles/new?preset=home-dumbbells");
    await back();
    expect(api.listGymProfiles()).toHaveLength(1);
    await act(async () => router.push("/gym-profiles/new?preset=home-dumbbells"));
    await press("Save");
    expect(api.listGymProfiles().map(({ name }) => name)).toEqual(["Commercial gym", "Home dumbbells"]);
  });
});

describe("the plates of a Gym Profile", () => {
  it("are counted one weight at a time, with a weight of one's own added", async () => {
    const api = await open("/gym-profiles/:id");
    await press("Another plate");
    await fireEvent.changeText(screen.getByLabelText("Weight (kg)"), "20");
    await press("Add");
    expect(screen.getByText("Already in the list")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Weight (kg)"), "7,5");
    await press("Add");
    await press("Increase 7.5 kg plate pairs");
    await fireEvent.changeText(screen.getByLabelText("25 kg plate pairs"), "0");
    await press("Save");
    expect(api.listGymProfiles()[0].plates.map(({ weightKg, pairs }) => [weightKg, pairs])).toEqual([
      [20, 2],
      [15, 1],
      [10, 2],
      [7.5, 2],
      [5, 2],
      [2.5, 2],
      [1.25, 2],
    ]);
  });
});
