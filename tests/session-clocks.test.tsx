import { act, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { useNow } from "../src/components/session/useNow";

const START = new Date("2026-03-02T10:00:00.300Z").getTime();

function Clock({ id, beat }: { id: string; beat: number | null }) {
  drawn.push(id);
  return <Text testID={id}>{useNow(beat) - START}</Text>;
}
let drawn: string[] = [];
const advance = (ms: number) => act(() => jest.advanceTimersByTime(ms));

beforeEach(() => {
  drawn = [];
  jest.useFakeTimers({ now: START });
});
afterEach(() => jest.useRealTimers());

describe("the clocks of the live Session", () => {
  it("turn over together, once a second, at the very moment the rest ends", async () => {
    const restEnds = START + 1400;
    await render(
      <>
        <Clock id="elapsed" beat={restEnds} />
        <Clock id="rest" beat={restEnds} />
      </>,
    );
    drawn = [];
    await advance(399);
    expect(drawn).toEqual([]);
    await advance(1);
    expect(screen.getByTestId("rest")).toHaveTextContent("400");
    expect([...drawn].sort()).toEqual(["elapsed", "rest"]);
    drawn = [];
    await advance(999);
    expect(drawn).toEqual([]);
    await advance(1);
    expect(screen.getByTestId("rest")).toHaveTextContent("1400");
    expect([...drawn].sort()).toEqual(["elapsed", "rest"]);
  });

  it("stand still without a beat", async () => {
    await render(<Clock id="rest" beat={null} />);
    drawn = [];
    await advance(5000);
    expect(drawn).toEqual([]);
  });
});
