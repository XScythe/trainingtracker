import { describe, expect, test } from "bun:test";
import { dependenciesChanged, nativeConfigFiles } from "../../scripts/native-build";

describe("native build trigger", () => {
  test("flags native config files only", () => {
    expect(nativeConfigFiles(["app.json", "android/build.gradle", "plugins/x.js", "src/a.ts", "README.md"])).toEqual(["app.json", "android/build.gradle", "plugins/x.js"]);
    expect(nativeConfigFiles(["src/a.ts"])).toEqual([]);
  });

  test("package.json counts only when dependencies change", () => {
    const a = JSON.stringify({ scripts: { x: "1" }, dependencies: { a: "1" } });
    expect(dependenciesChanged(a, JSON.stringify({ scripts: { x: "2" }, dependencies: { a: "1" } }))).toBe(false);
    expect(dependenciesChanged(a, JSON.stringify({ dependencies: { a: "2" } }))).toBe(true);
  });
});
