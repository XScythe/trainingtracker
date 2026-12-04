import { render, screen } from "@testing-library/react-native";
import HomeScreen from "../app/index";

describe("HomeScreen", () => {
  it("says there is no Next Up yet", async () => {
    await render(<HomeScreen />);
    expect(screen.getByText(/No Next Up yet/)).toBeTruthy();
  });
});
