import { spawnSync } from "node:child_process";

export const nativeConfigFiles = (files: string[]): string[] =>
  files.filter((f) => f === "app.json" || f.startsWith("app.config.") || f.startsWith("android/") || f.startsWith("plugins/"));

export const dependenciesChanged = (before: string, after: string): boolean => {
  const deps = (text: string) => {
    try {
      const pkg = JSON.parse(text);
      return JSON.stringify([pkg.dependencies, pkg.devDependencies]);
    } catch {
      return text;
    }
  };
  return deps(before) !== deps(after);
};

const git = (...args: string[]) => spawnSync("git", args, { encoding: "utf8" });

const changedFiles = (base: string) => git("diff", "--name-only", "--diff-filter=d", base).stdout.split("\n").filter(Boolean);

const main = () => {
  if (git("rev-parse", "--verify", "-q", "origin/main").status !== 0) return 0;
  const base = git("merge-base", "origin/main", "HEAD").stdout.trim() || "origin/main";
  const native = nativeConfigFiles(changedFiles(base));
  const depsChanged = dependenciesChanged(git("show", `${base}:package.json`).stdout, git("show", "HEAD:package.json").stdout);
  if (native.length === 0 && !depsChanged) {
    console.log("native build skipped: no native config changed against origin/main");
    return 0;
  }
  console.log(`native build: ${depsChanged ? "package.json dependencies" : native.join(", ")} changed; running Gradle release build`);
  const steps: [string, string[], string?][] = [
    ["bun", ["run", "expo", "prebuild", "--platform", "android", "--no-install"]],
    ["./gradlew", ["assembleRelease", "-PreactNativeArchitectures=x86_64"], "android"],
  ];
  for (const [cmd, args, cwd] of steps) {
    if (spawnSync(cmd, args, { stdio: "inherit", cwd }).status !== 0) return 1;
  }
  return 0;
};

if (import.meta.main) process.exit(main());
