// test-inputs: docs/design modules/session-notification
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const root = path.resolve(__dirname, "../..");
const resolveConfig = require("tailwindcss/resolveConfig");
const { theme } = resolveConfig(require(path.join(root, "tailwind.config.js")));
const guide = () => fs.readFileSync(path.join(root, "docs/design/style-guide.md"), "utf8");

// The tokens ticket #98 names.
const COLORS = {
  bg: "#0F1211",
  surface: "#171B1A",
  "surface-raised": "#212625",
  border: "#323A37",
  text: "#ECEFEC",
  "text-muted": "#A0A9A4",
  "text-subtle": "#737D78",
  accent: "#8FB996",
  "on-accent": "#0F1211",
  danger: "#E5847E",
  warning: "#D9AC66",
  info: "#8AB2D0",
};

/** The body rows of the table under a `###` heading of the guide, each cell without its backticks. */
const guideTable = (heading: string): string[][] => {
  const section = guide().split(`\n### ${heading}\n`)[1]?.split("\n#")[0];
  if (!section) throw new Error(`the guide has no "### ${heading}" section`);
  return section
    .split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.replaceAll("`", "").trim()),
    );
};

/** WCAG 2.x relative luminance and contrast ratio. */
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

describe("Tailwind theme", () => {
  it("exposes only the semantic color tokens", () => {
    expect(theme.colors).toEqual(COLORS);
  });

  it("has the type scale", () => {
    const scale = Object.fromEntries(
      ["display", "timer", "title", "heading", "row", "body", "caption"].map((name) => [name, theme.fontSize[name][0]]),
    );
    expect(scale).toEqual({ display: "56px", timer: "40px", title: "28px", heading: "20px", row: "17px", body: "16px", caption: "13px" });
  });

  it("gives cards a 12 radius", () => {
    expect(theme.borderRadius.card).toBe("12px");
  });
});

describe("contrast of the text-on-background pairs the style guide allows", () => {
  const pairs = guideTable("Allowed text and background pairs").flatMap(([text = "", backgrounds = "", sizes = ""]) =>
    backgrounds.split(", ").map((background) => ({ text, background, sizes })),
  );

  it("measures the ratio the way WCAG does", () => {
    expect(ratio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(ratio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });

  it("covers every color token that is used for text", () => {
    const texts = new Set(pairs.map((p) => p.text));
    expect([...texts].sort()).toEqual(["accent", "bg", "danger", "info", "on-accent", "text", "text-muted", "text-subtle", "warning"]);
  });

  it.each(pairs)("$text on $background ($sizes size) meets AA", ({ text, background, sizes }) => {
    expect(["any", "large"]).toContain(sizes);
    expect(COLORS).toHaveProperty([text]);
    expect(COLORS).toHaveProperty([background]);
    const color = (name: string) => COLORS[name as keyof typeof COLORS];
    expect(ratio(color(text), color(background))).toBeGreaterThanOrEqual(sizes === "any" ? 4.5 : 3);
  });
});

describe("the style guide's color table", () => {
  it("lists the tokens with their values", () => {
    expect(Object.fromEntries(guideTable("Color tokens").map(([name, value]) => [name, value]))).toEqual(COLORS);
  });
});

describe("the Session notification", () => {
  it("is drawn in the accent, which Kotlin cannot read from the tokens", () => {
    const kotlin = path.join(
      root,
      "modules/session-notification/android/src/main/java/expo/modules/sessionnotification/NotificationPoster.kt",
    );
    expect(fs.readFileSync(kotlin, "utf8")).toContain(`0xFF${COLORS.accent.slice(1)}.toInt()`);
  });
});
