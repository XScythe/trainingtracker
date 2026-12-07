import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { guardCommands } from "../../scripts/guards";

const root = path.resolve(__dirname, "../..");
const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const ALLOWLIST = "src/theme/raw-palette-allowlist.json";

/** Runs the guard as `bun run guards` does, over a scratch checkout holding `files`. */
const guard = (files: Record<string, string>, allow: { path: string; reason: string }[] = []) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raw-palette-"));
  scratch.push(dir);
  for (const [file, text] of Object.entries({ [ALLOWLIST]: JSON.stringify(allow), ...files })) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  const r = spawnSync("bun", [path.join(root, "scripts/raw-palette.ts")], { cwd: dir, encoding: "utf8" });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
};

const screen = (classes: string) => `export const A = () => <View className="${classes}" />;\n`;

describe("the raw palette guard", () => {
  it("is one of the guards, before a commit and before a push", () => {
    for (const quick of [true, false]) {
      expect(guardCommands(quick).map((g) => g.command.join(" "))).toContain("bun scripts/raw-palette.ts");
    }
  });

  it.each(["app/index.tsx", "app/programs/[id].tsx", "src/components/Card.tsx"])("fails on a raw palette class in %s", (file) => {
    const { status, output } = guard({ [file]: screen("p-4 bg-gray-100") });
    expect(status).toBe(1);
    expect(output).toContain(`${file}:1`);
    expect(output).toContain("bg-gray-100");
  });

  it("passes the same class in a file on the allowlist", () => {
    const { status } = guard({ "app/index.tsx": screen("p-4 bg-gray-100") }, [{ path: "app/index.tsx", reason: "not yet restyled" }]);
    expect(status).toBe(0);
  });

  it("still fails other files while one is on the allowlist", () => {
    const { status, output } = guard({ "app/index.tsx": screen("bg-white"), "app/other.tsx": screen("text-black") }, [
      { path: "app/index.tsx", reason: "not yet restyled" },
    ]);
    expect(status).toBe(1);
    expect(output).toContain("app/other.tsx:1");
    expect(output).not.toContain("app/index.tsx:1");
  });

  it("asks every allowlist entry for a reason", () => {
    const { status, output } = guard({ "app/index.tsx": screen("bg-white") }, [{ path: "app/index.tsx", reason: " " }]);
    expect(status).toBe(1);
    expect(output).toContain("needs a reason");
  });

  it("leaves the primitives in src/components/ui/ alone", () => {
    expect(guard({ "src/components/ui/Button.tsx": screen("bg-white") }).status).toBe(0);
  });

  it.each([
    "text-white",
    "border-b-blue-700",
    "active:bg-slate-200",
    "!text-red-500",
    "bg-black/50",
    "placeholder-zinc-400",
    "bg-[#ff0000]",
    "text-[rgb(1,2,3)]",
  ])("catches %s", (name) => {
    expect(guard({ "app/a.tsx": screen(name) }).status).toBe(1);
  });

  it("catches a class chosen at run time and one beside an interpolation", () => {
    expect(guard({ "app/a.tsx": 'export const c = (on: boolean) => (on ? "bg-amber-500" : "");\n' }).status).toBe(1);
    expect(guard({ "app/a.tsx": "export const c = (x: string) => `mt-2 ${x} text-gray-600`;\n" }).status).toBe(1);
  });

  it("passes semantic tokens, sizes, and prose that only mentions a color", () => {
    const source = [
      "// bg-white was the old background",
      screen("bg-bg bg-surface-raised text-text-muted text-on-accent border-border text-title text-[20px] border-2"),
      'export const label = "White rice, black beans";',
    ].join("\n");
    expect(guard({ "app/a.tsx": source }).status).toBe(0);
  });
});
