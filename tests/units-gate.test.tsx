import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { UnitsGate } from "../src/components/UnitsGate";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";

function app(db: ReturnType<typeof openTestDatabase>) {
  return (
    <AppDataProvider api={createAppDataApi(db)}>
      <UnitsGate>
        <Text>Home</Text>
      </UnitsGate>
    </AppDataProvider>
  );
}

describe("UnitsGate", () => {
  it("asks for units on first launch, defaulting to kg, and persists the choice", async () => {
    const db = openTestDatabase();
    await render(app(db));
    expect(screen.getByText("Which units do you use?")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "kg", selected: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole("radio", { name: "lb" }));
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Home")).toBeTruthy();
    expect(createAppDataApi(db).getWeightUnit()).toBe("lb");
  });

  it("skips the step on later launches", async () => {
    const db = openTestDatabase();
    createAppDataApi(db).setWeightUnit("kg");
    await render(app(db));
    expect(screen.getByText("Home")).toBeTruthy();
    expect(screen.queryByText("Which units do you use?")).toBeNull();
  });
});
