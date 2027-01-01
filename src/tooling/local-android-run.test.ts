// Running the app on Android from a clean checkout leaves nothing for a later commit to pick up (#168).
// test-inputs: modules .gitignore
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, test } from "vitest";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => JSON.parse(readFileSync(path.join(root, file), "utf8"));

// What `expo start` runs on tsconfig.json while typed routes are off; it rewrites the file when `updates` is not empty.
const { getTSConfigRemoveUpdates } = createRequire(createRequire(__filename).resolve("expo/package.json"))(
  "@expo/cli/build/src/start/server/type-generation/tsconfig",
) as { getTSConfigRemoveUpdates: (tsConfig: unknown) => { updates: Set<string> } };

describe("a local Android run", () => {
  test("`expo start` has nothing to rewrite in tsconfig.json", () => {
    expect(read("app.json").expo.experiments?.typedRoutes).toBeUndefined();
    expect([...getTSConfigRemoveUpdates(read("tsconfig.json")).updates]).toEqual([]);
  });

  test("prebuild has nothing to rewrite in the android script", () => {
    expect(read("package.json").scripts.android).toBe("expo run:android");
  });

  const modules = readdirSync(path.join(root, "modules"));

  test.each(modules)("Git ignores the Gradle build output of the %s module", (name) => {
    const built = `modules/${name}/android/build/outputs/built.aar`;
    const ignored = spawnSync("git", ["-c", "core.excludesFile=/dev/null", "check-ignore", "--no-index", built], {
      cwd: root,
      encoding: "utf8",
    });
    expect(ignored.stdout.trim()).toBe(built);
  });
});
