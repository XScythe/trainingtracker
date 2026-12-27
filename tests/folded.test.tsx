import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { Folded } from "../src/components/Folded";

const rows = (count: number) => Array.from({ length: count }, (_, i) => <Text key={i}>{`row ${i + 1}`}</Text>);

describe("Folded", () => {
  it("shows five rows, and the rest when asked", async () => {
    await render(<Folded rows={rows(8)} what="muscles" />);
    expect(screen.getAllByText(/^row/)).toHaveLength(5);
    await fireEvent.press(screen.getByRole("button", { name: "3 more muscles" }));
    expect(screen.getAllByText(/^row/)).toHaveLength(8);
    await fireEvent.press(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.getAllByText(/^row/)).toHaveLength(5);
  });

  it("does not fold a single row away", async () => {
    await render(<Folded rows={rows(6)} what="muscles" />);
    expect(screen.getAllByText(/^row/)).toHaveLength(6);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
