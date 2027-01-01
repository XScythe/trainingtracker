import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const script = path.resolve(import.meta.dir, "../../scripts/ci/maestro-run.sh");
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Runs a shard of `flows` with an `adb` and a `maestro` that only note how they were called; `fail` names a flow that fails. */
const runShard = (flows: string[], fail = "") => {
  const dir = mkdtempSync(path.join(tmpdir(), "tt-maestro-run-test-"));
  dirs.push(dir);
  const fake = (name: string, body: string) => {
    writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\necho "${name} $*" >> calls\n${body}\n`);
    chmodSync(path.join(dir, name), 0o755);
  };
  fake("adb", "");
  fake("maestro", `for a in "$@"; do if [[ $a == "$FAIL" ]]; then echo "[Failed] $a (1s)"; exit 1; fi; done; echo "[Passed] $2 (1s)"`);
  const { exitCode } = Bun.spawnSync(["bash", script], {
    cwd: dir,
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, FLOWS: flows.join("\n"), FAIL: fail },
  });
  const read = (file: string) => (existsSync(path.join(dir, file)) ? readFileSync(path.join(dir, file), "utf8") : "");
  const calls = read("calls")
    .split("\n")
    .filter((line) => /font_scale|^maestro test/.test(line))
    .map((line) => line.replace(/ --format .*$/, ""));
  return { exitCode, calls, log: read("maestro.log") };
};

const scale = (value: string) => `adb shell settings put system font_scale ${value}`;

test("runs the large-text flows by themselves at text size 1.3, and puts it back", () => {
  const { exitCode, calls, log } = runShard([".maestro/a.yaml", ".maestro/b-large-text.yaml", ".maestro/c.yaml"]);
  expect(exitCode).toBe(0);
  expect(calls).toEqual([
    "maestro test .maestro/a.yaml .maestro/c.yaml",
    scale("1.3"),
    "maestro test .maestro/b-large-text.yaml",
    scale("1.0"),
  ]);
  expect(log.match(/\[Passed\]/g)).toHaveLength(2);
});

test("leaves the text size alone without such a flow, also one that only has the words in its name", () => {
  const { calls } = runShard([".maestro/a.yaml", ".maestro/large-text-settings.yaml"]);
  expect(calls).toEqual(["maestro test .maestro/a.yaml .maestro/large-text-settings.yaml"]);
});

test("runs a shard of large-text flows alone", () => {
  const { exitCode, calls } = runShard([".maestro/b-large-text.yaml", ".maestro/d-large-text.yml"]);
  expect(exitCode).toBe(0);
  expect(calls).toEqual([scale("1.3"), "maestro test .maestro/b-large-text.yaml .maestro/d-large-text.yml", scale("1.0")]);
});

test.each([".maestro/a.yaml", ".maestro/b-large-text.yaml"])("fails the shard when %s fails, after running the others", (failing) => {
  const { exitCode, calls, log } = runShard([".maestro/a.yaml", ".maestro/b-large-text.yaml"], failing);
  expect(exitCode).not.toBe(0);
  expect(calls).toEqual(["maestro test .maestro/a.yaml", scale("1.3"), "maestro test .maestro/b-large-text.yaml", scale("1.0")]);
  expect(log).toContain(`[Failed] ${failing}`);
});
