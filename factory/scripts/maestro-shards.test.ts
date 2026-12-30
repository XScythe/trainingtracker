import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { flowCommandCount, flowCosts, flowFiles, MAX_SHARDS, parseTimings, planShards } from "../../scripts/ci/maestro-shards";

const repo = path.join(import.meta.dir, "..", "..");
const realFlows = flowFiles(path.join(repo, ".maestro"));

describe("parseTimings", () => {
  test("reads the passed flows of a maestro test log, in seconds", () => {
    const log = [
      "Waiting for flows to complete...",
      "[Passed] exercise-library (1m 16s)",
      "ERROR        | Failed to bind to texture: invalid color buffer.",
      "[Passed] home (16s)",
      "[Passed] session-report (2m)",
      "[Failed] analytics (1m 2s) (Element not found)",
      "9/9 Flows Passed in 10m 35s",
    ].join("\n");
    expect(parseTimings(log)).toEqual({ "exercise-library": 76, home: 16, "session-report": 120 });
  });

  test("reads names with spaces and parentheses, and a passed flow with a warning", () => {
    const log = [
      "[Passed] spaced name (5s)",
      "[Passed] sets (drop) (1m 1s)",
      "[Passed] flaky (7s) (Warning)",
      "[Passed] quick (635ms)",
    ].join("\n");
    expect(parseTimings(log)).toEqual({ "spaced name": 5, "sets (drop)": 61, flaky: 7 });
  });
});

describe("flowCommandCount", () => {
  const files: Record<string, string> = {
    ".maestro/flow.yaml": [
      "appId: app.example",
      "---",
      "- runFlow: subflows/start.yaml",
      "- tapOn: Home",
      "- runFlow:",
      "    when:",
      "      visible: Later",
      "    commands:",
      "      - tapOn: Later",
      "      - back",
      "- repeat:",
      "    times: 2",
      "    commands:",
      "      - scroll",
    ].join("\n"),
    ".maestro/subflows/start.yaml": ["appId: app.example", "---", "- launchApp", "- runFlow: inner.yaml"].join("\n"),
    ".maestro/subflows/inner.yaml": ["- tapOn: Start", "- tapOn: Go"].join("\n"),
  };
  const read = (file: string) => {
    const content = files[file];
    if (content === undefined) throw new Error(`no ${file}`);
    return content;
  };

  test("counts each command, a runFlow as what it runs, and subflows relative to the file naming them", () => {
    // runFlow(1) + start: launchApp(1) + runFlow(1) + inner(2); tapOn(1); runFlow(1) + 2 inline; repeat(1) + 1.
    expect(flowCommandCount(".maestro/flow.yaml", read)).toBe(5 + 1 + 3 + 2);
  });

  test("counts every flow in .maestro", () => {
    const dir = path.join(import.meta.dir, "..", "..", ".maestro");
    expect(realFlows.length).toBeGreaterThan(0);
    for (const flow of realFlows) expect(flowCommandCount(path.join(dir, flow))).toBeGreaterThan(0);
  });
});

describe("flowCosts", () => {
  test("uses a flow's timing, and estimates an untimed one at the timed flows' seconds per command", () => {
    expect(flowCosts({ timed: 50, other: 10, fresh: 40 }, { timed: 100, other: 20, gone: 999 })).toEqual({
      timed: 100,
      other: 20,
      fresh: 80,
    });
  });

  test("estimates every flow when none is timed yet", () => {
    expect(flowCosts({ a: 10, b: 20 }, {})).toEqual({ a: 15, b: 30 });
  });
});

describe("planShards", () => {
  const flows = (count: number, seconds: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`f${i}`, seconds]));

  test("runs every flow exactly once", () => {
    const costs = { a: 128, b: 114, c: 108, d: 84, e: 76, f: 47, g: 38, h: 25, i: 16 };
    const shards = planShards(costs);
    expect(shards.flatMap((s) => s.flows).sort()).toEqual(Object.keys(costs).sort());
    expect(shards.map((s) => s.seconds).reduce((a, b) => a + b)).toBe(636);
  });

  const longest = (costs: Record<string, number>) => Math.max(...planShards(costs).map((s) => s.seconds));

  test("adds a shard only while it ends the run sooner", () => {
    // What run 49249922958's flows took: 858 s, the longest 179 s. Four shards would end at 222 s, five at 182 s.
    const costs = {
      "personal-record": 179,
      "session-report": 162,
      analytics: 124,
      session: 116,
      "program-builder": 82,
      "exercise-library": 51,
      "lyfta-import": 42,
      "bug-report": 36,
      backup: 27,
      "weigh-in": 24,
      home: 15,
    };
    expect(planShards(costs)).toHaveLength(5);
    expect(longest(costs)).toBe(182);
  });

  test("runs short flows together rather than on emulators of their own", () => {
    expect(planShards(flows(2, 10))).toHaveLength(1);
    expect(planShards(flows(3, 10))).toHaveLength(2);
  });

  test("stops at the most shards there are", () => {
    expect(planShards(flows(100, 120))).toHaveLength(MAX_SHARDS);
  });

  test("never plans more shards than flows", () => {
    expect(planShards({ long: 3000 })).toEqual([{ flows: ["long"], seconds: 3000 }]);
  });

  test("balances the shards: none ends later than the longest flow past an even split", () => {
    const costs = { a: 128, b: 114, c: 108, d: 84, e: 76, f: 47, g: 38, h: 25, i: 16, j: 130 };
    const shards = planShards(costs);
    const even = 766 / shards.length;
    for (const shard of shards) expect(shard.seconds).toBeLessThanOrEqual(even + 130);
    // Longest-first greedy on these costs: within a flow of each other.
    const seconds = shards.map((s) => s.seconds);
    expect(Math.max(...seconds) - Math.min(...seconds)).toBeLessThanOrEqual(130);
  });

  test("plans the same shards for the same costs, whatever order they come in", () => {
    const costs = { b: 40, a: 40, c: 90, d: 300 };
    const reversed = Object.fromEntries(Object.entries(costs).toReversed());
    expect(planShards(reversed)).toEqual(planShards(costs));
  });
});

// What follows runs the workflow's own lines: the planner, then the emulator step's test command and the failure summary.

const temporary: string[] = [];
afterAll(() => {
  for (const dir of temporary) rmSync(dir, { recursive: true, force: true });
});

/**
 * `maestro test` as Maestro 2.13.0 prints it (TestCommand.runShardSuite): one flow file and no report format takes the
 * single-flow path, which prints no `[Passed]`/`[Failed]` records. A report's folder must exist, or the run fails.
 */
const FAKE_MAESTRO = `#!/usr/bin/env bash
shift
flows=() format= output= out=
while (($#)); do
  case $1 in
    --format) format=$2; shift 2 ;;
    --output) output=$2; shift 2 ;;
    --test-output-dir) out=$2; shift 2 ;;
    *) flows+=("$1"); shift ;;
  esac
done
printf '%s\\n' "\${flows[@]}" > maestro-args
for flow in "\${flows[@]}"; do [[ -f $flow ]] || { echo "Flow path does not exist: $flow"; exit 1; }; done
status=0
[[ \${#flows[@]} == 1 && -z $format ]] && single=1 || single=
[[ $single ]] || echo "Waiting for flows to complete..."
for flow in "\${flows[@]}"; do
  name=\${flow##*/} name=\${name%.*}
  if [[ $name == "$FAKE_FAILS" ]]; then
    status=1
    [[ $single ]] && echo "Assert that \\"x\\" is visible... FAILED" || echo "[Failed] $name (3s) (Assertion is false)"
  else
    [[ $single ]] && echo "Assert that \\"x\\" is visible... COMPLETED" || echo "[Passed] $name (1m 5s)"
  fi
done
if [[ $format ]]; then echo "<testsuites/>" > "$output" || exit 1; fi
mkdir -p "$out/flow/logs" && echo "a log" > "$out/flow/logs/device-logcat.txt"
exit $status
`;

const FAKE_ADB = `#!/usr/bin/env bash
[[ "$*" == "logcat -d -v time" ]] || exit 0
echo "12-21 14:13:50.123 W/InputMethodManager( 4242): Ignoring showSoftInput() as view is not served."
echo "12-21 14:13:50.200 W/Wifi( 1): another app"
`;

/** A checkout-shaped folder: the repo's scripts, a fake maestro and adb, and either the real flows or the given files. */
function workspace(files?: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), "maestro-shards-"));
  temporary.push(dir);
  symlinkSync(path.join(repo, "scripts"), path.join(dir, "scripts"));
  if (!files) symlinkSync(path.join(repo, ".maestro"), path.join(dir, ".maestro"));
  for (const [name, content] of Object.entries(files ?? {})) {
    mkdirSync(path.dirname(path.join(dir, ".maestro", name)), { recursive: true });
    writeFileSync(path.join(dir, ".maestro", name), content);
  }
  mkdirSync(path.join(dir, "bin"));
  writeFileSync(path.join(dir, "bin", "maestro"), FAKE_MAESTRO);
  chmodSync(path.join(dir, "bin", "maestro"), 0o755);
  // The device's log; the real adb would wait for a device.
  writeFileSync(path.join(dir, "bin", "adb"), FAKE_ADB);
  chmodSync(path.join(dir, "bin", "adb"), 0o755);
  return dir;
}

type Entry = { shard: number; flows: string };

/** The matrix the `plan` command prints for that folder and those earlier timings. */
function plannedMatrix(dir: string, timings: Record<string, number> = {}): Entry[] {
  writeFileSync(path.join(dir, "timings.json"), JSON.stringify(timings));
  const script = path.join(repo, "scripts", "ci", "maestro-shards.ts");
  const result = Bun.spawnSync([process.execPath, script, "plan", "timings.json"], { cwd: dir });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  return (JSON.parse(result.stdout.toString().replace(/^matrix=/, "")) as { include: Entry[] }).include;
}

type Step = { name?: string; run?: string; if?: string; with?: { name?: string; script?: string } };
type Job = { needs?: string; if?: string; concurrency?: Record<string, unknown>; env?: Record<string, string>; steps: Step[] };

const jobsOf = <Name extends string>(file: string) =>
  (Bun.YAML.parse(readFileSync(path.join(repo, ".github/workflows", file), "utf8")) as { jobs: Record<Name, Job> }).jobs;
const { plan, journey } = jobsOf<"plan" | "journey">("maestro.yml");
const { build, native } = jobsOf<"build" | "native">("apk.yml");

function step(found: (step: Step) => boolean, job: Job = journey): Step {
  const match = job.steps.find(found);
  if (!match) throw new Error("the job has no such step");
  return match;
}

/** GitHub's `${{ }}` for the expressions these steps use; anything else is a failure, not an empty string. */
function render(text: string, shard: number): string {
  return text.replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_, expression: string) => {
    if (expression === "matrix.shard") return String(shard);
    if (expression === "github.run_id") return "4242";
    const value = expression.startsWith("env.") ? journey.env?.[expression.slice(4)] : undefined;
    if (value === undefined) throw new Error(`unknown expression: ${expression}`);
    return render(value, shard);
  });
}

const jobEnv = (shard: number) => Object.fromEntries(Object.entries(journey.env ?? {}).map(([k, v]) => [k, render(v, shard)]));

/** The emulator step's last line, run by `sh -c` as android-emulator-runner runs each line. */
function runShard(dir: string, entry: Entry, fails = "") {
  const script = step((s) => s.with?.script?.includes("app.apk") === true).with?.script ?? "";
  const env = { ...process.env, ...jobEnv(entry.shard), FLOWS: entry.flows, FAKE_FAILS: fails, PATH: `${dir}/bin:${process.env.PATH}` };
  const result = Bun.spawnSync(["sh", "-c", script.trim().split("\n").at(-1) ?? ""], { cwd: dir, env });
  const log = existsSync(path.join(dir, "maestro.log")) ? readFileSync(path.join(dir, "maestro.log"), "utf8") : "";
  return { exitCode: result.exitCode, log, ran: readFileSync(path.join(dir, "maestro-args"), "utf8").trim().split("\n") };
}

function failureSummary(dir: string, shard: number): string {
  const run = step((s) => s.name === "Failure summary").run ?? "";
  const summary = path.join(dir, "summary.md");
  const env = { ...process.env, ...jobEnv(shard), GITHUB_STEP_SUMMARY: summary };
  expect(Bun.spawnSync(["bash", "-e", "-c", render(run, shard)], { cwd: dir, env }).exitCode).toBe(0);
  return readFileSync(summary, "utf8");
}

describe("the matrix", () => {
  const flow = "appId: app.example\n---\n- launchApp\n";
  const flows = [
    "home.yaml",
    "another-flow.yml",
    "twin.yaml",
    "twin.yml",
    "spaced name.yml",
    "sets [1].yaml",
    "linked.yml",
    "my-config.yaml",
    "app.config.yml",
  ];
  const notFlows = {
    "config.yaml": "flows:\n  - '*'\n",
    "config.yml": "flows:\n  - '*'\n",
    "README.md": "# flows",
    "shouted.YML": flow,
    "folder.yml/inner.yaml": flow,
    "subflows/start.yaml": flow,
  };
  const fixture = () => {
    const dir = workspace({ ...Object.fromEntries(flows.filter((f) => f !== "linked.yml").map((f) => [f, flow])), ...notFlows });
    symlinkSync("home.yaml", path.join(dir, ".maestro", "linked.yml"));
    return dir;
  };
  const expected = flows.map((f) => `.maestro/${f}`).sort();
  // Long flows, so they are spread over several shards.
  const slow = Object.fromEntries(flows.map((f) => [path.parse(f).name, 240]));

  test("holds every flow file exactly once under its own name, .yaml and .yml, and nothing else", () => {
    for (const timings of [{}, slow]) {
      const planned = plannedMatrix(fixture(), timings).flatMap((entry) => entry.flows.split("\n"));
      expect(planned.sort()).toEqual(expected);
    }
  });

  test("hands each path to maestro as one argument", () => {
    for (const timings of [{}, slow]) {
      const dir = fixture();
      const ran = plannedMatrix(dir, timings).flatMap((entry) => {
        const shard = runShard(dir, entry);
        expect(shard.exitCode, shard.log).toBe(0);
        return shard.ran;
      });
      expect(ran.sort()).toEqual(expected);
    }
  });

  test("costs a .yml flow by the timing of its name", () => {
    const planned = plannedMatrix(fixture(), { ...slow, "another-flow": 100 * 240 });
    expect(planned.map((entry) => entry.flows)).toContain(".maestro/another-flow.yml");
  });
});

describe("the plan step", () => {
  /** The build job's "Plan shards" script, run by `bash -e` as GitHub runs it, over the given earlier runs' timing files. */
  function planStep(timingFiles: Record<string, Record<string, number>>) {
    const dir = workspace({ "a.yaml": "- launchApp\n", "b.yaml": "- launchApp\n" });
    mkdirSync(path.join(dir, "timings"));
    for (const [file, timings] of Object.entries(timingFiles)) {
      mkdirSync(path.dirname(path.join(dir, "timings", file)), { recursive: true });
      writeFileSync(path.join(dir, "timings", file), JSON.stringify(timings));
    }
    const env = { ...process.env, GITHUB_OUTPUT: path.join(dir, "output"), GITHUB_STEP_SUMMARY: path.join(dir, "summary.md") };
    const run = step((s) => s.name === "Plan shards", plan).run ?? "";
    const result = Bun.spawnSync(["bash", "-e", "-c", run], { cwd: dir, env });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    expect(readFileSync(path.join(dir, "output"), "utf8")).toStartWith("matrix=");
    return readFileSync(path.join(dir, "summary.md"), "utf8");
  }

  test("estimates every flow when no earlier run left timings", () => {
    const summary = planStep({});
    expect(summary).toContain("a.yaml 2s (estimated)");
    expect(summary).toContain("b.yaml 2s (estimated)");
  });

  test.each(["1/maestro-log-1", "1/maestro log 1", "1/maestro-log [1]", "1/maestro-log-*", "1/\tmaestro\tlog"])(
    "reads the timings under %j as one file",
    (folder) => {
      const summary = planStep({ [`${folder}/maestro.log.json`]: { a: 70, b: 30 } });
      expect(summary).toContain("a.yaml 70s");
      expect(summary).toContain("b.yaml 30s");
    },
  );

  test("takes the newest run's timing of a flow", () => {
    const summary = planStep({
      "200/maestro log/maestro.log.json": { a: 90 },
      "100/maestro log/maestro.log.json": { a: 10, b: 20 },
    });
    expect(summary).toContain("a.yaml 90s");
    expect(summary).toContain("b.yaml 20s");
  });
});

describe("a shard's records", () => {
  /** Plans with `name` far slower than the rest, which gives it a shard of its own. */
  function alone(dir: string, name: string): Entry {
    // Every flow needs a timing: an untimed one would be estimated from the slow flow's rate and be as slow. The others are
    // long enough together to be worth a second shard.
    const timings = Object.fromEntries(realFlows.map((f) => [path.parse(f).name, f === `${name}.yaml` ? 100_000 : 1000]));
    const entry = plannedMatrix(dir, timings).find((e) => e.flows === `.maestro/${name}.yaml`);
    if (!entry) throw new Error(`${name} has no shard of its own`);
    return entry;
  }

  function expectRecords(dir: string, entry: Entry, name: string) {
    const passed = runShard(dir, entry);
    expect(passed.exitCode, passed.log).toBe(0);
    expect(parseTimings(passed.log)[name]).toBe(65);

    const failed = runShard(dir, entry, name);
    expect(failed.exitCode).not.toBe(0);
    const summary = failureSummary(dir, entry.shard);
    expect(summary).toContain(`[Failed] ${name} `);
    expect(summary).not.toContain("No flow failed");
    expect(summary).toContain("W/InputMethodManager: Ignoring showSoftInput()");
    expect(summary).not.toContain("another app");
  }

  test.each(realFlows)("%s alone in its shard records its timing and its failure", (file) => {
    const dir = workspace();
    const name = path.parse(file).name;
    expectRecords(dir, alone(dir, name), name);
  });

  const flow = "appId: app.example\n---\n- launchApp\n";

  test.each(["only.yaml", "only.yml", "spaced name.yml", "sets [1].yaml"])("the only flow there is, %s, records both", (file) => {
    const dir = workspace({ [file]: flow });
    const [entry, ...more] = plannedMatrix(dir);
    expect(more).toEqual([]);
    expectRecords(dir, entry, path.parse(file).name);
  });

  test("only a shard that failed keeps the device's log of its flows", () => {
    const dir = workspace({ "a.yaml": flow });
    const [entry] = plannedMatrix(dir) as [Entry];
    const log = path.join(dir, "maestro-out/flow/logs/device-logcat.txt");
    runShard(dir, entry);
    expect(existsSync(log)).toBe(false);
    runShard(dir, entry, "a");
    expect(existsSync(log)).toBe(true);
  });

  test("a shard of several flows records each timing and the failed one", () => {
    const dir = workspace({ "a.yaml": flow, "b.yml": flow, "c d.yaml": flow });
    const [entry] = plannedMatrix(dir) as [Entry];
    expect(entry.flows.split("\n")).toHaveLength(3);
    const passed = runShard(dir, entry);
    expect(parseTimings(passed.log)).toEqual({ a: 65, b: 65, "c d": 65 });
    const failed = runShard(dir, entry, "b");
    expect(failed.exitCode).not.toBe(0);
    expect(parseTimings(failed.log)).toEqual({ a: 65, "c d": 65 });
    expect(failureSummary(dir, entry.shard)).toContain("[Failed] b ");
  });
});

describe("a failed shard's download instructions", () => {
  const upload = () => step((s) => s.with?.name === "${{ env.SCREENSHOTS }}");

  test.each([...Array.from({ length: MAX_SHARDS }, (_, i) => i + 1), 12])("shard %i downloads the artifact it uploads", (shard) => {
    const dir = workspace({});
    writeFileSync(path.join(dir, "maestro.log"), "[Failed] home (3s)\n");
    const uploaded = render(upload().with?.name ?? "", shard);
    expect(uploaded).toBe(`maestro-screenshots-${shard}`);
    const summary = failureSummary(dir, shard);
    expect(summary).toContain(`\`gh run download 4242 -n ${uploaded}\``);
    expect(summary).toContain(`the \`${uploaded}\` artifact`);
  });

  test("no comment or doc names the artifact without its shard", () => {
    const flows = path.join(repo, ".maestro");
    const files = [
      ...readdirSync(flows, { recursive: true, encoding: "utf8" }).map((f) => path.join(".maestro", f)),
      ".github/workflows/maestro.yml",
    ];
    for (const file of files.filter((f) => /\.(ya?ml|md)$/.test(f))) {
      expect(readFileSync(path.join(repo, file), "utf8"), file).not.toMatch(/maestro-screenshots(?!-)/);
    }
  });
});

/**
 * `gh` as the wait for the APK calls it: the artifact downloads from the FAKE_READY_AFTER-th try, and the jobs API
 * reports the native job's conclusion, or fails like a dropped connection for "error".
 */
const FAKE_GH = `#!/usr/bin/env bash
if [[ $1 == api ]]; then
  [[ $FAKE_BUILD == error ]] && exit 1
  echo "$FAKE_BUILD"
  exit 0
fi
[[ "$1 $2 $3" == "run download 4242" ]] || exit 2
while (($#)); do
  [[ $1 == --dir ]] && dir=$2
  shift
done
echo try >> tries
if (($(wc -l < tries) < FAKE_READY_AFTER)); then echo partial > "$dir/app.apk"; exit 1; fi
echo apk > "$dir/app.apk"
`;

describe("a shard waiting for the APK", () => {
  /** The emulator step's first line, run by `sh -c`, against the fake `gh`. */
  function waitForApk(readyAfter: number, buildConclusion: string) {
    const dir = workspace({});
    writeFileSync(path.join(dir, "bin", "gh"), FAKE_GH);
    chmodSync(path.join(dir, "bin", "gh"), 0o755);
    const script = step((s) => s.with?.script?.includes("app.apk") === true).with?.script ?? "";
    const env = {
      ...process.env,
      PATH: `${dir}/bin:${process.env.PATH}`,
      GITHUB_RUN_ID: "4242",
      GITHUB_REPOSITORY: "owner/repo",
      APK_POLL_SECONDS: "0",
      FAKE_READY_AFTER: String(readyAfter),
      FAKE_BUILD: buildConclusion,
    };
    const result = Bun.spawnSync(["sh", "-c", script.trim().split("\n")[0] ?? ""], { cwd: dir, env, timeout: 20_000 });
    const apk = path.join(dir, "app.apk");
    return { exitCode: result.exitCode, stderr: result.stderr.toString(), apk: existsSync(apk) ? readFileSync(apk, "utf8") : "" };
  }

  test("boots its emulator while the build runs", () => {
    expect(journey.needs).toBe("plan");
    expect(build.needs).toBeUndefined();
  });

  test("takes the APK once the build has uploaded it", () => {
    expect(waitForApk(3, "")).toMatchObject({ exitCode: 0, apk: "apk\n" });
  });

  test("keeps waiting when the jobs API fails", () => {
    expect(waitForApk(3, "error")).toMatchObject({ exitCode: 0, apk: "apk\n" });
  });

  test("takes an APK uploaded between its try and the build's end", () => {
    expect(waitForApk(2, "success")).toMatchObject({ exitCode: 0, apk: "apk\n" });
  });

  test.each(["failure", "cancelled", "skipped", "success"])("gives up when the native job ended in %s without an APK", (conclusion) => {
    const waited = waitForApk(1_000_000, conclusion);
    expect(waited.exitCode).not.toBe(0);
    expect(waited.stderr).toContain(conclusion);
    expect(waited.apk).toBe("");
  });
});

describe("the native APK", () => {
  const gradle = (job: Job) => job.steps.filter((s) => /gradlew (assemble|:)/.test(s.run ?? ""));

  test("is built by Gradle only when no run has built it", () => {
    expect(gradle(build)).toEqual([]);
    expect(native.if).toBe("needs.build.outputs.found == 'false'");
    expect(gradle(native).length).toBeGreaterThan(0);
    for (const s of gradle(native)) expect(s.if, s.name).toBe("steps.apk.outputs.found == 'false'");
  });

  test("is built by one run at a time, and no run waiting for it is cancelled", () => {
    expect(native.concurrency).toEqual({ group: "native-apk-${{ needs.build.outputs.key }}", queue: "max" });
  });

  test("gets this commit's JS without Gradle, and that is checked against Gradle's on every full build", () => {
    for (const job of [build, native]) {
      expect(step((s) => s.name === "JS bundle into the native APK", job).run).toContain("scripts/ci/bundle-js.sh");
    }
    const full = step((s) => s.name === "Full APK build", native);
    expect(full.run).toContain("scripts/ci/bundle-js.sh");
    expect(full.run).toContain("cmp ");
  });
});

/** The artifacts API and the download, over the artifacts in artifacts.json; those of a run in `gone` no longer download. */
const FAKE_STORE = `#!/usr/bin/env bash
if [[ $1 == api ]]; then
  [[ $2 == "repos/owner/repo/actions/artifacts?name=key-1&per_page=100" ]] || exit 2
  exec jq -r "$4" artifacts.json
fi
[[ "$1 $2 $4 $5" == "run download --name key-1" ]] || exit 2
[[ " $GONE " == *" $3 "* ]] && exit 1
echo "apk of run $3" > "$7/app-release.apk"
`;

describe("native-apk.sh, looking for an APK another run built", () => {
  const artifact = (run: number, { expired = false, from = 1 } = {}) => ({
    expired,
    workflow_run: { id: run, repository_id: 1, head_repository_id: from },
  });
  function find(artifacts: unknown[] | null, gone = "") {
    const dir = workspace({});
    writeFileSync(path.join(dir, "bin", "gh"), FAKE_STORE);
    chmodSync(path.join(dir, "bin", "gh"), 0o755);
    if (artifacts) writeFileSync(path.join(dir, "artifacts.json"), JSON.stringify({ artifacts }));
    const env = { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, GITHUB_REPOSITORY: "owner/repo", GONE: gone };
    const result = Bun.spawnSync(["bash", path.join(repo, "scripts/ci/native-apk.sh"), "key-1", "native.apk"], { cwd: dir, env });
    const apk = path.join(dir, "native.apk");
    return { exitCode: result.exitCode, stdout: result.stdout.toString(), apk: existsSync(apk) ? readFileSync(apk, "utf8") : "" };
  }

  test("takes one of any PR of this repository", () => {
    expect(find([artifact(7)])).toEqual({ exitCode: 0, stdout: "found=true\n", apk: "apk of run 7\n" });
  });

  test("never takes one of a fork, nor one that expired", () => {
    expect(find([artifact(7, { from: 2 }), artifact(8, { expired: true })])).toEqual({ exitCode: 0, stdout: "found=false\n", apk: "" });
  });

  test("goes on to the next when one is gone", () => {
    expect(find([artifact(7), artifact(8)], "7")).toMatchObject({ stdout: "found=true\n", apk: "apk of run 8\n" });
  });

  test("fails when the store cannot be read, rather than build again", () => {
    expect(find(null).exitCode).not.toBe(0);
  });
});
