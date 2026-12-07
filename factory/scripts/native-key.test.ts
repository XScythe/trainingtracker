// The journey reuses a cached APK, replacing only its JS, when scripts/ci/native-key.sh prints the same key. Two layers:
// the script's contract against a stand-in Expo (always run), and a table of Android-output changes against the locked
// Expo packages (an install and about forty prebuilds, so on request): NATIVE_KEY_REAL=1 bun test factory/scripts/native-key.test.ts
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

const root = path.resolve(__dirname, "../..");
const script = path.join(root, "scripts/ci/native-key.sh");

// Hooks export GIT_DIR and friends; fixtures must not inherit them or they would act on the real repo.
const isolatedEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: "1",
};

type Files = Record<string, string>;
const write = (dir: string, files: Files) => {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
};

const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir, env: isolatedEnv, encoding: "utf8" });

const run = (dir: string, env: Record<string, string> = {}) => {
  const result = spawnSync("bash", [script], { cwd: dir, encoding: "utf8", env: { ...isolatedEnv, ...env } });
  const value = (name: string) => new RegExp(`^${name}=(.+)$`, "m").exec(result.stdout)?.[1];
  return { ...result, key: value("key"), gradle: value("gradle") };
};

// A stand-in Expo. Its prebuild writes whatever `engine/` holds into android/ (and chats on stdout, like the real one),
// and its app config script embeds `embedded.json`. The fingerprint is constant: it is the part that misses changes.
const standIn: Files = {
  "node_modules/@expo/fingerprint/bin/cli.js": 'console.log(JSON.stringify({ hash: "fingerprint" }));\n',
  "node_modules/expo-constants/scripts/getAppConfig.js":
    'const fs = require("node:fs"); const [, , root, out] = process.argv; fs.copyFileSync(`${root}/embedded.json`, `${out}/app.config`);\n',
  "bin/bun":
    '#!/bin/sh\n[ "$*" = "x expo prebuild --platform android --no-install" ] || exit 64\necho "Created native directory"\nmkdir android && cp -R engine/. android/\n',
  "engine/app/build.gradle": 'versionName "1"\n',
  "engine/app/src/main/AndroidManifest.xml": "<manifest/>\n",
  "embedded.json": '{"version":"1"}\n',
  "plugins/extra.gradle": "// 1\n",
  "src/a.ts": "export const a = 1;\n",
  "app/index.tsx": "export default 1;\n",
  "assets/icon.png": "not really a png\n",
  ".gitignore": "android/\nnode_modules/\nbin/\n",
};

const makeFixture = (changes: Files = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "native-key-"));
  write(dir, { ...standIn, ...changes });
  fs.chmodSync(path.join(dir, "bin/bun"), 0o755);
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  return dir;
};

const runFixture = (changes: Files = {}) => {
  const dir = makeFixture(changes);
  const result = run(dir, { PATH: `${path.join(dir, "bin")}:${process.env.PATH}` });
  fs.rmSync(dir, { recursive: true, force: true });
  expect(result.stderr).not.toContain("No such file");
  expect(result.status).toBe(0);
  return result;
};

describe("native-key.sh, the journey's APK cache decision", () => {
  test.each<[string, Files]>([
    ["generated Gradle", { "engine/app/build.gradle": 'versionName "2"\n' }],
    ["generated manifest", { "engine/app/src/main/AndroidManifest.xml": '<manifest android:icon="@drawable/missing"/>\n' }],
    ["a file prebuild adds that no media pattern names", { "engine/app/src/main/res/raw/data.bin": "1" }],
    ["the app config Gradle embeds", { "embedded.json": '{"version":"1","extra":{"a":1}}\n' }],
    ["a plugins/ file the generated Gradle can apply by path", { "plugins/extra.gradle": "// 2\n" }],
  ])("a change to %s asks for a full build and keeps the Gradle cache", (_name, change) => {
    const before = runFixture();
    const after = runFixture(change);
    expect(after.key).not.toBe(before.key);
    expect(after.gradle).toBe(before.gradle);
  });

  test("JS edits reuse the APK, from any directory", () => {
    const before = runFixture();
    expect(runFixture().key).toBe(before.key);
    expect(runFixture({ "src/a.ts": "export const a = 2;\n", "app/index.tsx": "export default 2;\n" }).key).toBe(before.key);
  });

  test("stdout holds only the two output lines", () => {
    expect(runFixture().stdout).toMatch(/^key=journey-apk-v1-fingerprint-[0-9a-f]+-[0-9a-f]+\ngradle=gradle-v3-fingerprint\n$/);
  });

  test.each<[string, Files]>([
    ["prebuild", { "bin/bun": "#!/bin/sh\nexit 1\n" }],
    ["the app config script", { "node_modules/expo-constants/scripts/getAppConfig.js": "process.exit(1);\n" }],
  ])("a failure of %s prints no key", (_name, change) => {
    const dir = makeFixture(change);
    const result = run(dir, { PATH: `${path.join(dir, "bin")}:${process.env.PATH}` });
    expect(result.status).not.toBe(0);
    expect(result.stdout).toBe("");
  });

  test("refuses a checkout that already has android/, and leaves it alone", () => {
    const dir = makeFixture({ "android/local.properties": "mine\n" });
    const result = run(dir, { PATH: `${path.join(dir, "bin")}:${process.env.PATH}` });
    expect(result.status).not.toBe(0);
    expect(result.stdout).toBe("");
    expect(fs.readFileSync(path.join(dir, "android/local.properties"), "utf8")).toBe("mine\n");
  });
});

// The table. `base` sets a scenario up on top of this repo's files and `edit` is the change under test.
type Row = { name: string; base?: Files; edit: Files };

const appJson = (expo: Record<string, unknown> = {}, android: Record<string, unknown> = {}) => {
  const config = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8")) as { expo: Record<string, any> };
  const merged = { ...config.expo, ...expo, android: { ...config.expo.android, ...android } };
  return JSON.stringify({ expo: merged });
};

const dynamicConfig = (file: "app.config.js" | "app.config.ts", fields: string): Files => ({
  [file]:
    file === "app.config.js"
      ? `module.exports = ({ config }) => ({ ...config, ${fields} });\n`
      : `export default ({ config }: { config: any }) => ({ ...config, ${fields} });\n`,
});

/** A local config plugin, listed after the app's own. `body` sees `config`, `mods`, `read` (from the project root). */
const plugin = (body: string, side: Files): Files => ({
  "app.json": appJson({ plugins: ["expo-router", "./plugins/local"] }),
  "plugins/local.js": `const mods = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
module.exports = (config) => { ${body} };
`,
  ...side,
});

const gradlePlugin = (side: string) =>
  `return mods.withAppBuildGradle(config, (c) => { c.modResults.contents += read(${JSON.stringify(side)}); return c; });`;
const iconPlugin = `return mods.withAndroidManifest(config, (c) => {
  c.modResults.manifest.application[0].$["android:roundIcon"] = read("plugins/icon.txt").trim(); return c; });`;
const rawFilePlugin = `return mods.withDangerousMod(config, ["android", (c) => {
  const raw = path.join(c.modRequest.platformProjectRoot, "app/src/main/res/raw");
  fs.mkdirSync(raw, { recursive: true });
  fs.writeFileSync(path.join(raw, "data.bin"), read("plugins/data.txt")); return c; }]);`;
const applyByPath =
  "return mods.withAppBuildGradle(config, (c) => { c.modResults.contents += 'apply from: \"../../plugins/extra.gradle\"\\n'; return c; });";

const buildChanges: Row[] = [
  { name: "app.json expo.version", edit: { "app.json": appJson({ version: "0.1.1" }) } },
  { name: "app.json expo.android.version", edit: { "app.json": appJson({}, { version: "0.2.0" }) } },
  { name: "app.json expo.android.versionCode", edit: { "app.json": appJson({}, { versionCode: 7 }) } },
  ...(["app.config.js", "app.config.ts"] as const).flatMap((file): Row[] => [
    { name: `${file} version`, base: dynamicConfig(file, 'version: "1.0.0"'), edit: dynamicConfig(file, 'version: "1.0.1"') },
    {
      name: `${file} versionCode`,
      base: dynamicConfig(file, "android: { ...config.android, versionCode: 1 }"),
      edit: dynamicConfig(file, "android: { ...config.android, versionCode: 2 }"),
    },
  ]),
  {
    name: "withAppBuildGradle side file",
    base: plugin(gradlePlugin("plugins/snippet.gradle"), { "plugins/snippet.gradle": "// 1\n" }),
    edit: { "plugins/snippet.gradle": "// 2\n" },
  },
  {
    name: "withAndroidManifest resource reference",
    base: plugin(iconPlugin, { "plugins/icon.txt": "@mipmap/ic_launcher_round" }),
    edit: { "plugins/icon.txt": "@mipmap/ic_launcher" },
  },
  {
    name: "withAndroidManifest reference to a missing resource",
    base: plugin(iconPlugin, { "plugins/icon.txt": "@mipmap/ic_launcher_round" }),
    edit: { "plugins/icon.txt": "@mipmap/missing" },
  },
  { name: "app.json expo.runtimeVersion", edit: { "app.json": appJson({ runtimeVersion: "2" }) } },
  { name: "app.json expo.android.runtimeVersion", edit: { "app.json": appJson({}, { runtimeVersion: "2" }) } },
  { name: "app.json expo.name", edit: { "app.json": appJson({ name: "Renamed" }) } },
  { name: "app.json expo.extra (only the embedded app config)", edit: { "app.json": appJson({ extra: { flag: true } }) } },
  {
    name: "plugin side file outside plugins/",
    base: plugin(gradlePlugin("native/snippet.gradle"), { "native/snippet.gradle": "// 1\n" }),
    edit: { "native/snippet.gradle": "// 2\n" },
  },
  {
    name: "file a plugin copies into res/raw",
    base: plugin(rawFilePlugin, { "plugins/data.txt": "1" }),
    edit: { "plugins/data.txt": "2" },
  },
  {
    name: "Gradle file under plugins/ applied by path",
    base: plugin(applyByPath, { "plugins/extra.gradle": "// 1\n" }),
    edit: { "plugins/extra.gradle": "// 2\n" },
  },
  {
    name: "version app.config.js reads from a file under src/",
    base: {
      "app.config.js": 'module.exports = ({ config }) => ({ ...config, version: require("./src/version.json").version });\n',
      "src/version.json": '{"version":"1.0.0"}\n',
    },
    edit: { "src/version.json": '{"version":"1.0.1"}\n' },
  },
];

const jsOnlyChanges: Row[] = [
  { name: "a screen", edit: { "app/probe.tsx": "export default function Probe() { return null; }\n" } },
  { name: "a domain module", edit: { "src/domain/probe.ts": "export const probe = 1;\n" } },
];

describe.skipIf(!process.env.NATIVE_KEY_REAL)("native-key.sh against the locked Expo packages", () => {
  // One project with its own install, put back to this repo's files before each run, as a CI checkout is.
  let project = "";
  beforeAll(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), "native-key-real-"));
    const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, env: isolatedEnv, encoding: "utf8" });
    for (const file of tracked.split("\0").filter((f) => f && fs.existsSync(path.join(root, f)))) {
      fs.cpSync(path.join(root, file), path.join(project, file), { recursive: true });
    }
    git(project, "init", "-q");
    git(project, "add", "-A");
    git(project, "commit", "-qm", "base");
    execFileSync(process.execPath, ["install", "--frozen-lockfile", "--ignore-scripts"], {
      cwd: project,
      env: isolatedEnv,
      stdio: "ignore",
    });
  }, 600_000);
  afterAll(() => fs.rmSync(project, { recursive: true, force: true }));

  const seen = new Map<string, string>();
  const keyFor = (files: Files) => {
    const id = JSON.stringify(files);
    const cached = seen.get(id);
    if (cached) return cached;
    git(project, "reset", "-q", "--hard");
    git(project, "clean", "-qfdx", "-e", "node_modules");
    write(project, files);
    git(project, "add", "-A");
    const result = run(project, { CI: "1" });
    if (!result.key) throw new Error(`no key: ${result.stderr}`);
    seen.set(id, result.key);
    return result.key;
  };

  test.each(buildChanges)(
    "full build: $name",
    ({ base = {}, edit }) => {
      expect(keyFor({ ...base, ...edit })).not.toBe(keyFor(base));
    },
    900_000,
  );

  test.each(jsOnlyChanges)(
    "reuses the APK: $name",
    ({ base = {}, edit }) => {
      expect(keyFor({ ...base, ...edit })).toBe(keyFor(base));
    },
    900_000,
  );
});
