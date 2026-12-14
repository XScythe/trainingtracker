/**
 * @jest-environment <rootDir>/tests/support/skia-environment.js
 */
import { render } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { WeightChart } from "../src/components/WeightChart";
import { colors } from "../src/theme";
import { kg, type Kg } from "../src/domain/units";

// The chart's series are drawn for real, by victory-native's Line and Scatter on CanvasKit, and read back as pixels. Only the
// CartesianChart around them is stood in for: it needs a device layout, so the stand-in scales the rows onto the canvas itself.
// Skia is taken from its CommonJS build, which Jest can load, drawing with the CanvasKit the environment starts.
jest.mock("@shopify/react-native-skia", () => ({
  ...jest.requireActual("@shopify/react-native-skia/lib/commonjs/renderer/components"),
  Skia: jest.requireActual("@shopify/react-native-skia/lib/commonjs/skia/web").JsiSkApi((globalThis as { CanvasKit?: unknown }).CanvasKit),
  useFont: () => null,
}));

type Row = { day: number; weighIn: number; trend: number | null };
type Points = { x: number; y: number | undefined }[];
type Chart = {
  data: Row[];
  domain: { x: [number, number]; y: [number, number] };
  children: (args: { points: { weighIn: Points; trend: Points } }) => ReactNode;
};
const mockChart: { current?: Chart } = {};
// The line's path is built by d3, whose default build Jest cannot load; its UMD build is the same code.
jest.mock("d3-path", () => jest.requireActual("../node_modules/d3-path/dist/d3-path.min.js"));
jest.mock("d3-shape", () => jest.requireActual("../node_modules/d3-shape/dist/d3-shape.min.js"));
// Skia's renderer asks for the device's native module on load; drawing offscreen does not use it.
jest.mock("@shopify/react-native-skia/lib/commonjs/skia/NativeSetup", () => ({}));
// Nothing here is animated.
jest.mock("../node_modules/victory-native/dist/cartesian/components/AnimatedPath", () => ({ AnimatedPath: () => null }));
jest.mock("victory-native", () => ({
  Line: jest.requireActual("../node_modules/victory-native/dist/cartesian/components/Line").Line,
  Scatter: jest.requireActual("../node_modules/victory-native/dist/cartesian/components/Scatter").Scatter,
  CartesianChart: (props: Chart) => {
    mockChart.current = props;
    return null;
  },
}));

const WIDTH = 320;
const HEIGHT = 240;
const EDGE = 20;
const scale = (value: number, [from, to]: [number, number], start: number, end: number) =>
  start + ((value - from) / (to - from)) * (end - start);

/** Local time on a day of March 2026. */
const at = (day: number, hour = 8) => new Date(2026, 2, day, hour).getTime();
const weighIn = (day: number, weightKg: number, hour = 8) => ({ recordedAt: at(day, hour), weightKg: kg(weightKg) });

/** The chart of `weighIns` drawn without its axes: where each day's Trend Weight is, and the color of any pixel. */
async function draw(weighIns: { recordedAt: number; weightKg: Kg }[]) {
  await render(<WeightChart weighIns={weighIns} unit="kg" />);
  const { data, domain, children } = mockChart.current!;
  const points = (key: "weighIn" | "trend") =>
    data.map((row) => ({
      x: scale(row.day, domain.x, EDGE, WIDTH - EDGE),
      y: row[key] === null ? undefined : scale(row[key], domain.y, HEIGHT - EDGE, EDGE),
    }));
  const { makeOffscreenSurface, drawOffscreen } = require("@shopify/react-native-skia/lib/commonjs/headless");
  // Skia's offscreen renderer is a React root of its own, outside the testing library: it must not wait for an act().
  const scope = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean | undefined };
  const inAct = scope.IS_REACT_ACT_ENVIRONMENT;
  scope.IS_REACT_ACT_ENVIRONMENT = false;
  const image = await drawOffscreen(
    makeOffscreenSurface(WIDTH, HEIGHT),
    children({ points: { weighIn: points("weighIn"), trend: points("trend") } }),
  );
  scope.IS_REACT_ACT_ENVIRONMENT = inAct;
  const pixels: Uint8Array = image.readPixels();
  const isColor = (x: number, y: number, hex: string) => {
    const i = (Math.round(y) * WIDTH + Math.round(x)) * 4;
    return [1, 3, 5].every((from, channel) => Math.abs(pixels[i + channel] - Number.parseInt(hex.slice(from, from + 2), 16)) < 8);
  };
  let trendPixels = 0;
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) if (isColor(x, y, colors.info)) trendPixels++;
  return { trend: points("trend").filter((p): p is { x: number; y: number } => p.y !== undefined), isColor, trendPixels };
}

describe("Trend Weight on a chart of one day", () => {
  it.each([
    ["the first Weigh-in", [weighIn(1, 80)]],
    ["two Weigh-ins of one day", [weighIn(1, 80, 7), weighIn(1, 81, 20)]],
    ["two Weigh-ins of one time", [weighIn(1, 80), weighIn(1, 81)]],
    ["Weigh-ins of one day too close together to tell apart", [80, 80.1, 80.2, 80.3, 80.1].map((weight, i) => weighIn(1, weight, 7 + i))],
    ["Weigh-ins at the first and last minute of a day", [weighIn(1, 90, 0), weighIn(1, 70, 23)]],
  ])("shows with %s, around the dot it coincides with", async (_name, weighIns) => {
    const { trend, isColor } = await draw(weighIns);
    expect(trend).toHaveLength(1);
    const [{ x, y }] = trend;
    // A ring: Trend Weight color 8 pixels to each side of the day's point, the dot's own color in the middle.
    expect([isColor(x - 8, y, colors.info), isColor(x + 8, y, colors.info), isColor(x, y, colors["text-muted"])]).toEqual([
      true,
      true,
      true,
    ]);
  });
});

describe("Trend Weight on a chart of several days", () => {
  it.each([
    ["consecutive days", [weighIn(1, 80), weighIn(2, 82)]],
    ["days with gaps", [weighIn(1, 80), weighIn(20, 82)]],
    ["several Weigh-ins on each", [weighIn(1, 80, 7), weighIn(1, 81, 20), weighIn(2, 83, 7), weighIn(2, 82, 20)]],
    ["an unchanged weight", [weighIn(1, 80), weighIn(2, 80), weighIn(3, 80)]],
  ])("is a line from day to day, with %s", async (_name, weighIns) => {
    const { trend, isColor, trendPixels } = await draw(weighIns);
    expect(trend.length).toBeGreaterThan(1);
    expect(trendPixels).toBeGreaterThan(100);
    for (const [i, from] of trend.slice(0, -1).entries()) {
      const to = trend[i + 1];
      expect(isColor((from.x + to.x) / 2, (from.y + to.y) / 2, colors.info)).toBe(true);
    }
    // No ring: 8 pixels above a day's point there is no Trend Weight color.
    expect(trend.filter((p) => isColor(p.x, p.y - 8, colors.info))).toEqual([]);
  });
});

// This suite swaps Jest's environment for one with CanvasKit, and must keep jest-expo's guard when it does. Expo's lazy globals
// require() their code on first read; unguarded, Jest reads every global as it resets modules, and on CI's Node 24 that failed the
// whole suite before its first test. Last in the file, because these empty Jest's module registry.
describe("the Jest environment of this suite", () => {
  const lazyGlobals = () => Object.keys(globalThis).filter((key) => "get" in (Object.getOwnPropertyDescriptor(globalThis, key) ?? {}));

  it("leaves Expo's lazy globals unread when modules reset", () => {
    const before = lazyGlobals();
    expect(before).toContain("fetch");
    jest.resetModules();
    expect(lazyGlobals()).toEqual(before);
  });

  it("runs no getter of a global when modules reset, not even one that throws", () => {
    const get = jest.fn(() => {
      throw new ReferenceError("read outside of the test code");
    });
    Object.defineProperty(globalThis, "lazyProbe", { configurable: true, enumerable: true, get });
    expect(() => jest.resetModules()).not.toThrow();
    expect(get).not.toHaveBeenCalled();
    Reflect.deleteProperty(globalThis, "lazyProbe");
  });

  it("still clears a mocked function on the global scope when modules reset", () => {
    const mocked = jest.fn();
    Object.assign(globalThis, { mockedProbe: mocked });
    mocked();
    jest.resetModules();
    expect(mocked).not.toHaveBeenCalled();
    Reflect.deleteProperty(globalThis, "mockedProbe");
  });
});
