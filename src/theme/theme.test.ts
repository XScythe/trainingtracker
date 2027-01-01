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

const COLORS = {
  bg: "#0F1211",
  surface: "#1A1F1D",
  "surface-raised": "#262D2A",
  border: "#353D39",
  text: "#EEF1EE",
  "text-muted": "#A8B1AC",
  "text-subtle": "#7D8782",
  accent: "#8FB996",
  "on-accent": "#0F1211",
  tonal: "#24352A",
  "on-tonal": "#C4DFC9",
  chosen: "#C4DFC9",
  "on-chosen": "#0F1211",
  rest: "#203C54",
  set: "#20402D",
  danger: "#EC9089",
  "danger-tonal": "#3A2523",
  warning: "#D9AC66",
  info: "#8AB2D0",
};

const over = (top: string, alpha: number, below: string) =>
  `#${[1, 3, 5]
    .map((at) => Number.parseInt(top.slice(at, at + 2), 16) * alpha + Number.parseInt(below.slice(at, at + 2), 16) * (1 - alpha))
    .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
    .join("")}`;

/** The brightest the Session notification's ground gets: a white photo drawn onto it as strongly as Kotlin draws one. */
const onWhitePhoto = (ground: string) => {
  const kotlin = fs.readFileSync(
    path.join(root, "modules/session-notification/android/src/main/java/expo/modules/sessionnotification/NotificationPhoto.kt"),
    "utf8",
  );
  return over("#FFFFFF", Number(/PHOTO_ALPHA = ([\d.]+)f/.exec(kotlin)![1]), ground);
};
const GROUNDS: Record<string, string> = { ...COLORS, "rest-photo": onWhitePhoto(COLORS.rest), "set-photo": onWhitePhoto(COLORS.set) };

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
    expect(scale).toEqual({ display: "64px", timer: "40px", title: "26px", heading: "19px", row: "17px", body: "16px", caption: "13px" });
  });

  it("rounds what is held inside something less than what holds it", () => {
    const { sheet, card, control, cell } = theme.borderRadius;
    expect([sheet, card, control, cell]).toEqual(["28px", "24px", "16px", "14px"]);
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
    expect([...texts].sort()).toEqual([
      "accent",
      "danger",
      "info",
      "on-accent",
      "on-chosen",
      "on-tonal",
      "text",
      "text-muted",
      "text-subtle",
      "warning",
    ]);
  });

  it.each(pairs)("$text on $background ($sizes size) meets AA", ({ text, background, sizes }) => {
    expect(["any", "large"]).toContain(sizes);
    expect(COLORS).toHaveProperty([text]);
    expect(GROUNDS).toHaveProperty([background]);
    expect(ratio(COLORS[text as keyof typeof COLORS], GROUNDS[background])).toBeGreaterThanOrEqual(sizes === "any" ? 4.5 : 3);
  });
});

describe("text on glass", () => {
  const glass = fs.readFileSync(path.join(root, "src/components/ui/Glass.tsx"), "utf8");
  const found = (pattern: RegExp) => Number(glass.match(pattern)?.[1]) / 100;
  // expo-blur's dark tint: #191919 at 69% of the intensity.
  const blurred = (below: string) =>
    over(COLORS.surface, found(/blurs \? "bg-surface\/(\d+)"/), over("#191919", found(/intensity=\{(\d+)\}/) * 0.69, below));
  const solid = (below: string) => over(COLORS.surface, found(/: "bg-surface\/(\d+)"/), below);

  // The brightest thing that can pass under a bar is a block of text color.
  it.each(["text", "text-muted", "accent"] as const)("%s meets AA whatever passes under it", (text) => {
    expect(ratio(COLORS[text], blurred(COLORS.text))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(COLORS[text], solid(COLORS.text))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("the style guide's color table", () => {
  it("lists the tokens with their values", () => {
    expect(Object.fromEntries(guideTable("Color tokens").map(([name, value]) => [name, value]))).toEqual(COLORS);
  });
});

describe("the Session notification", () => {
  it("is drawn in the accent and the blue of a rest, which Kotlin cannot read from the tokens", () => {
    const kotlin = path.join(
      root,
      "modules/session-notification/android/src/main/java/expo/modules/sessionnotification/NotificationPoster.kt",
    );
    for (const color of [COLORS.accent, COLORS.info]) expect(fs.readFileSync(kotlin, "utf8")).toContain(`0xFF${color.slice(1)}.toInt()`);
  });

  const xml = () => fs.readFileSync(path.join(root, "modules/session-notification/android/src/main/res/values/colors.xml"), "utf8");
  const color = (name: string) => new RegExp(`"session_notification_${name}">(#[0-9A-F]{6})<`).exec(xml())![1];

  // The same on a light shade and a dark one: it paints its own ground.
  it("stands on the tokens of a set and a rest, which Android cannot read either", () => {
    for (const [name, token] of [
      ["set_ground", COLORS.set],
      ["rest_ground", COLORS.rest],
      ["set_main", COLORS.accent],
      ["rest_main", COLORS.info],
      ["button", COLORS["surface-raised"]],
      ["text", COLORS.text],
    ] as const)
      expect(color(name)).toBe(token.toUpperCase());
  });

  it("keeps to the 4 dp grid and the corners of a control, as the style guide asks", () => {
    const res = path.join(root, "modules/session-notification/android/src/main/res");
    const read = (folder: string, prefix: string) =>
      fs
        .readdirSync(path.join(res, folder))
        .filter((name) => name.startsWith(prefix))
        .map((name) => fs.readFileSync(path.join(res, folder, name), "utf8"));
    const layouts = read("layout", "session_notification_");
    const spacings = layouts.flatMap((layout) => [...layout.matchAll(/="(\d+)dp"/g)].map((match) => Number(match[1])));
    expect(spacings.filter((dp) => dp % 4 !== 0)).toEqual([]);
    const shapes = [...read("drawable", "session_notification_button"), ...read("drawable", "session_notification_ground_")];
    const corners = shapes.flatMap((shape) => [...shape.matchAll(/android:radius="(\w+)"/g)].map((match) => match[1]));
    expect(corners).toEqual(Array(5).fill("16dp"));
  });

  it("draws only pairs the style guide allows", () => {
    const allowed = guideTable("Allowed text and background pairs").flatMap(([text = "", backgrounds = ""]) =>
      backgrounds.split(", ").map((background) => `${text} on ${background}`),
    );
    for (const pair of [
      "text on rest",
      "text on set",
      "text on rest-photo",
      "text on set-photo",
      "text on surface-raised",
      "on-accent on accent",
      "on-accent on info",
    ])
      expect(allowed).toContain(pair);
  });

  it("is legible on its grounds and its buttons", () => {
    for (const name of ["set", "rest"]) {
      expect(ratio(color("text"), color(`${name}_ground`))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(color("on_main_button"), color(`${name}_main`))).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio(color("on_button"), color("button"))).toBeGreaterThanOrEqual(4.5);
  });
});
