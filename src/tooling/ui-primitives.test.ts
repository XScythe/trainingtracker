// test-inputs: scripts
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkEnv } from "../../scripts/check";
import { replacedControls } from "../../scripts/ui-primitives";

const root = path.resolve(__dirname, "../..");
const ALLOWLIST = "src/theme/ui-primitives-allowlist.json";
const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Runs the UI primitives guard over a scratch checkout holding `files` and the allowlist `allow`. */
const guard = (files: Record<string, string>, allow: { path: string; reason: string }[] = []) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ui-primitives-"));
  scratch.push(dir);
  for (const [file, text] of Object.entries({ [ALLOWLIST]: JSON.stringify(allow), ...files })) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  const r = spawnSync("bun", [path.join(root, "scripts/ui-primitives.ts")], {
    cwd: dir,
    encoding: "utf8",
    env: checkEnv(),
  });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
};

const names = (source: string) => replacedControls("a.tsx", source).map((c) => c.name);

describe("the UI primitives guard", () => {
  it.each(["app/index.tsx", "app/programs/[id].tsx", "src/components/HistoryScreen.tsx"])("fails on a hand-made control in %s", (file) => {
    const { status, output } = guard({ [file]: 'import { Pressable, Text } from "react-native";\n' });
    expect(status).toBe(1);
    expect(output).toContain(`✗ ${file}:1 react-native \`Pressable\`: use Button, ListRow or Chip`);
  });

  it("passes the same file on the allowlist, and still fails the others", () => {
    const source = 'import { TextInput } from "react-native";\n';
    const { status, output } = guard({ "app/a.tsx": source, "app/b.tsx": source }, [{ path: "app/a.tsx", reason: "not yet restyled" }]);
    expect(status).toBe(1);
    expect(output).toContain("app/b.tsx:1");
    expect(output).not.toContain("app/a.tsx");
  });

  it("asks every allowlist entry for a reason", () => {
    const { status, output } = guard({}, [{ path: "app/a.tsx", reason: " " }]);
    expect(status).toBe(1);
    expect(output).toContain("the entry app/a.tsx needs a reason");
  });

  it("leaves the primitives in src/components/ui/ and tests alone", () => {
    const source = 'import { Pressable } from "react-native";\n';
    expect(guard({ "src/components/ui/Button.tsx": source, "src/components/Card.test.tsx": source }).status).toBe(0);
  });

  it("catches each control a primitive replaces, renamed or not", () => {
    const source = `import { Button, Pressable as Tap, TextInput, TouchableHighlight, TouchableNativeFeedback, TouchableOpacity,
      TouchableWithoutFeedback } from "react-native";`;
    expect(names(source)).toEqual([
      "Button",
      "Pressable",
      "TextInput",
      "TouchableHighlight",
      "TouchableNativeFeedback",
      "TouchableOpacity",
      "TouchableWithoutFeedback",
    ]);
  });

  it("passes Text, View, types, other modules and comments", () => {
    const source = [
      'import { Text, View, type PressableProps } from "react-native";',
      'import type { TextInputProps } from "react-native";',
      'import { Pressable } from "react-native-gesture-handler";',
      '// import { Pressable } from "react-native";',
    ].join("\n");
    expect(names(source)).toEqual([]);
  });
});
