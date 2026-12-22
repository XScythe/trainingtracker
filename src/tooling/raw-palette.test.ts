// test-inputs: scripts factory/scripts GLOSSARY.md
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkEnv } from "../../scripts/check";
import { rawColorClasses, rawPaletteProblems } from "../../scripts/raw-palette";

const require = createRequire(import.meta.url);
const root = path.resolve(__dirname, "../..");
const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const ALLOWLIST = "src/theme/raw-palette-allowlist.json";

const checkout = (files: Record<string, string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raw-palette-"));
  scratch.push(dir);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return dir;
};

const run = (cwd: string, args: string[]) => {
  const r = spawnSync("bun", args, { cwd, encoding: "utf8", env: checkEnv() });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
};

/** What the raw palette guard alone finds in a scratch checkout holding `files`; the tests of `bun run guards` run it as a process. */
const guard = (files: Record<string, string>, allow: { path: string; reason: string }[] = []) => {
  const problems = rawPaletteProblems(checkout({ [ALLOWLIST]: JSON.stringify(allow), ...files }));
  return { status: problems.length > 0 ? 1 : 0, output: problems.join("\n") };
};

/**
 * Runs `bun run guards` itself in a scratch checkout holding `files`, with this repository's package.json and scripts.
 * The three downloaded tools are stand-ins that pass, so the result is that of the guards written here.
 */
const guards = (files: Record<string, string>, args: string[] = []) => {
  const dir = checkout(files);
  for (const shared of ["package.json", "scripts", "node_modules", "factory/scripts"]) {
    fs.mkdirSync(path.dirname(path.join(dir, shared)), { recursive: true });
    fs.symlinkSync(path.join(root, shared), path.join(dir, shared));
  }
  expect(spawnSync("git", ["init", "-q"], { cwd: dir, env: checkEnv() }).status).toBe(0);
  const bin = path.join(dir, ".git/tools/bin");
  fs.mkdirSync(bin, { recursive: true });
  for (const tool of ["gitleaks", "actionlint", "zizmor"]) fs.writeFileSync(path.join(bin, tool), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  return run(dir, ["run", "guards", ...args]);
};

const screen = (classes: string) => `export const A = () => <View className="${classes}" />;\n`;

// Each test here spawns the whole guards suite (several TypeScript scans), which can pass 30 s on a busy host.
const SUITE_TIMEOUT = 120_000;

describe("bun run guards", () => {
  const modes = [
    { when: "before a push", args: [] },
    { when: "before a commit", args: ["--quick"] },
  ];

  it.each(modes)(
    "fails $when on a raw palette class, naming the file, line and class",
    ({ args }) => {
      const { status, output } = guards({ "app/index.tsx": screen("p-4 bg-gray-100") }, args);
      expect(status).toBe(1);
      expect(output).toContain("✗ raw-palette failed");
      expect(output).toContain("✗ app/index.tsx:1 raw color class `bg-gray-100`");
    },
    SUITE_TIMEOUT,
  );

  it.each(modes)(
    "passes $when the same class in a file on the allowlist",
    ({ args }) => {
      const { status, output } = guards(
        {
          "app/index.tsx": screen("p-4 bg-gray-100"),
          [ALLOWLIST]: JSON.stringify([{ path: "app/index.tsx", reason: "not yet restyled" }]),
        },
        args,
      );
      expect(output).not.toContain("✗");
      expect(status).toBe(0);
    },
    SUITE_TIMEOUT,
  );

  it(
    "fails on an allowlist entry without a reason",
    () => {
      const { status, output } = guards({
        "app/index.tsx": screen("bg-white"),
        [ALLOWLIST]: JSON.stringify([{ path: "app/index.tsx", reason: " " }]),
      });
      expect(status).toBe(1);
      expect(output).toContain("the entry app/index.tsx needs a reason");
    },
    SUITE_TIMEOUT,
  );

  it(
    "fails on a NativeWind color utility, in a component",
    () => {
      const { status, output } = guards({ "src/components/Toggle.tsx": screen("thumb-blue-700") }, ["--quick"]);
      expect(status).toBe(1);
      expect(output).toContain("✗ src/components/Toggle.tsx:1 raw color class `thumb-blue-700`");
    },
    SUITE_TIMEOUT,
  );

  it(
    "passes the primitives in src/components/ui/",
    () => {
      expect(guards({ "src/components/ui/Button.tsx": screen("bg-white") }).status).toBe(0);
    },
    SUITE_TIMEOUT,
  );
});

describe("the raw palette guard", () => {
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

// Every color utility family of Tailwind with NativeWind's presets, written out so that one the guard misses fails here.
const FAMILIES = `bg text decoration accent caret placeholder fill stroke shadow outline divide
  border border-x border-y border-s border-e border-t border-r border-b border-l
  ring ring-offset from via to color ripple thumb`.split(/\s+/);
const HUES = `slate gray zinc neutral stone red orange amber yellow lime green
  emerald teal cyan sky blue indigo violet purple fuchsia pink rose`.split(/\s+/);
const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];
const PALETTE = ["white", "black", ...HUES.flatMap((hue) => SHADES.map((shade) => `${hue}-${shade}`))];

const FORMS: [string, (name: string) => string][] = [
  ["plain", (name) => name],
  ["important", (name) => `!${name}`],
  ["with a variant", (name) => `active:${name}`],
  ["with an opacity", (name) => `${name}/50`],
  ["with all three", (name) => `dark:active:!${name}/[0.5]`],
];

/** The classes of `names` the guard lets through. */
const missed = (names: string[]) => {
  const found = new Set(rawColorClasses("a.ts", `const c = ${JSON.stringify(names.join(" "))};`).map((c) => c.name));
  return names.filter((name) => !found.has(name));
};

describe("every color utility family", () => {
  it("is on the list here, for both of NativeWind's presets", () => {
    const { colors: _tokens, ...theme } = require(path.join(root, "tailwind.config.js")).theme;
    const config = { ...require(path.join(root, "tailwind.config.js")), theme };
    const resolveConfig = require("tailwindcss/resolveConfig");
    const { createContext } = require("tailwindcss/lib/lib/setupContextUtils");
    const before = process.env.NATIVEWIND_OS;
    const families = new Set<string>();
    try {
      for (const platform of ["android", "web"]) {
        process.env.NATIVEWIND_OS = platform;
        const generated = new Set<string>(createContext(resolveConfig(config)).getClassList());
        for (const name of generated) {
          const color = PALETTE.find((c) => name.endsWith(`-${c}`));
          // `font-black` is a weight, not a color.
          if (color && name !== "font-black") families.add(name.slice(0, -color.length - 1));
        }
      }
    } finally {
      if (before === undefined) delete process.env.NATIVEWIND_OS;
      else process.env.NATIVEWIND_OS = before;
    }
    expect([...families].sort()).toEqual([...FAMILIES].sort());
  });

  // `tint-` is no Tailwind utility; the guard has always refused it.
  const families = [...FAMILIES, "tint"];

  it.each(FORMS)("is refused with every palette color, %s", (_, form) => {
    expect(missed(families.flatMap((family) => PALETTE.map((color) => form(`${family}-${color}`))))).toEqual([]);
  });

  it.each(["[#fff]", "[rgb(1,2,3)]", "[hsl(1,2%,3%)]"])("is refused with the written-out color %s", (color) => {
    expect(missed(families.map((family) => `${family}-${color}`))).toEqual([]);
  });

  it("passes what only looks like one", () => {
    const names = ["font-black", "elevation-sm", "ripple-borderless", "ripple-border", "thumb-accent", "color-text", "stroke-2"];
    expect(missed(names)).toEqual(names);
  });
});
