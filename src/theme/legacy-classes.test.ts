// test-inputs: app src
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { rawColorClasses } from "../../scripts/raw-palette";
import { colors } from "./index";

const root = path.resolve(__dirname, "../..");
const allowlist = JSON.parse(fs.readFileSync(path.join(__dirname, "raw-palette-allowlist.json"), "utf8")) as { path: string }[];

/** The app's stylesheet, as Tailwind builds it for the classes the app uses. */
const stylesheet = () => {
  const r = spawnSync(path.join(root, "node_modules/.bin/tailwindcss"), ["-i", "global.css", "-c", "tailwind.config.js"], {
    cwd: root,
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout;
};

const rule = (css: string, name: string): string | undefined => new RegExp(`\\n\\.${name} \\{([^}]*)\\}`).exec(css)?.[1];

const rgb = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)).join(" ");

describe("screens not yet restyled, on the dark theme", () => {
  const css = stylesheet();
  const used = [
    ...new Set(allowlist.flatMap((e) => rawColorClasses(e.path, fs.readFileSync(path.join(root, e.path), "utf8")).map((c) => c.name))),
  ].sort();
  const tokens = Object.values(colors).flatMap((hex) => [hex.toUpperCase(), rgb(hex)]);

  it.each(used)("draws %s in a token color", (name) => {
    const body = rule(css, name);
    expect(body).toBeDefined();
    expect(tokens.some((token) => body!.toUpperCase().includes(token))).toBe(true);
  });

  it("draws no other palette color", () => {
    expect(rule(css, "bg-red-500")).toBeUndefined();
    expect(rule(css, "text-gray-500")).toBeUndefined();
  });
});
