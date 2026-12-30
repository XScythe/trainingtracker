import { describe, expect, test } from "bun:test";
import { faultsIn, reportFaults } from "../../scripts/ci/fuzz-issue";
import type { Gh } from "../../scripts/ci/open-issue";

const line = (tag: string, text: string, pid = 4242) => `12-21 14:13:50.123 ${tag}( ${pid}): ${text}`;
const step = (text: string) => line("I/FuzzWalk", text, 99);
const crash = (app: string, exception = "java.lang.IllegalStateException: no view 17") => [
  line("E/AndroidRuntime", "FATAL EXCEPTION: main"),
  line("E/AndroidRuntime", `Process: ${app}, PID: 4242`),
  line("E/AndroidRuntime", exception),
];
const found = (...lines: string[]) => faultsIn({ "fuzz-1/logcat-1.txt": lines.join("\n") });

describe("the faults in a device log", () => {
  test("a crash comes with its exception and the steps before it", () => {
    expect(found(step("1 press 'Start'"), step("2 back"), ...crash("app.trainingtracker"), step("3 PROCESS GONE"))).toEqual([
      {
        what: "Crash: java.lang.IllegalStateException: no view 17",
        times: 1,
        before: ["1 press 'Start'", "2 back"],
        at: "fuzz-1/logcat-1.txt",
      },
    ]);
  });

  test.each([
    [
      "a native crash",
      line("F/libc", "Fatal signal 11 (SIGSEGV), code 1 in tid 4300 (hermes), pid 4242 (trainingtracker)"),
      "Native crash",
    ],
    ["a freeze", line("E/ActivityManager", "ANR in app.trainingtracker (app.trainingtracker/.MainActivity)", 500), "stopped answering"],
    ["a JavaScript error", line("E/ReactNativeJS", "TypeError: undefined is not a function"), "TypeError"],
    ["a JavaScript warning", line("W/ReactNativeJS", "'Session notification failed'"), "Session notification failed"],
    ["a process that is gone", step("3 PROCESS GONE"), "process ended"],
  ])("%s is one", (_name, logged, said) => {
    const faults = found(step("1 back"), logged);
    expect(faults).toHaveLength(1);
    expect(faults[0]?.what).toContain(said);
    expect(faults[0]?.before).toEqual(["1 back"]);
  });

  test("another app's faults, and what the app logs besides, are none", () => {
    expect(
      found(
        ...crash("com.google.android.gms"),
        line("F/libc", "Fatal signal 6 (SIGABRT), code -1 in tid 1 (main), pid 1 (surfaceflinger)"),
        line("E/ActivityManager", "ANR in com.android.systemui", 500),
        line("I/ReactNativeJS", "Running app"),
        line("W/ReactNativeJS", "ImageBackground is deprecated and will be removed in a future release."),
        "--------- beginning of crash",
      ),
    ).toEqual([]);
  });

  test.each([
    ["on one line", ["[RangeError: no Cardio Log 7b63]"]],
    [
      "with where it was thrown",
      ["{ [RangeError: no Cardio Log 7b63]", "  componentStack: 'at SessionScreen',", "  isComponentError: true }"],
    ],
  ])("an error that crashes the app is one fault, though it is logged before that, %s", (_name, logged) => {
    const exception = "com.facebook.react.common.JavascriptException: RangeError: no Cardio Log 7b63, stack:";
    const faults = found(...logged.map((text) => line("E/ReactNativeJS", text)), ...crash("app.trainingtracker", exception));
    expect(faults.map(({ what }) => what)).toEqual([`Crash: ${exception}`]);
  });

  test("one that comes again with other numbers is counted, not listed twice", () => {
    const again = crash("app.trainingtracker", "java.lang.IllegalStateException: no view 23");
    const faults = faultsIn({ a: crash("app.trainingtracker").join("\n"), b: again.join("\n") });
    expect(faults).toHaveLength(1);
    expect(faults[0]).toMatchObject({ times: 2, at: "a" });
  });
});

describe("the issue", () => {
  const report = (faults: Parameters<typeof reportFaults>[0]) => {
    const written: { args: string[]; body: string }[] = [];
    const gh: Gh = (args, body = "") => {
      if (args[0] === "api") return "[[]]";
      written.push({ args, body });
      return "";
    };
    reportFaults(faults, { id: "7", url: "https://x/runs/7", commit: "0123456789" }, gh);
    return written;
  };

  test("is not opened by a run without faults", () => expect(report([])).toEqual([]));

  test("says what happened, after which steps, and where the pictures are", () => {
    const [issue] = report([{ what: "Crash: boom ```", times: 3, before: ["1 back"], at: "fuzz-1/logcat-1.txt" }]);
    expect(issue?.args).toContain("Fuzzing found faults");
    for (const part of ["Crash: boom '''", "3 times", "1 back", "fuzz-1/logcat-1.txt", "https://x/runs/7", "gh run download 7"])
      expect(issue?.body).toContain(part);
  });

  test("stays within what GitHub takes", () => {
    const long = "x".repeat(300);
    const [issue] = report(
      Array.from({ length: 200 }, (_, i) => ({ what: `${long}${i}`, times: 1, before: Array(8).fill(long), at: "a" })),
    );
    expect(issue?.body.length).toBeLessThan(65_536);
    expect(issue?.body).toContain("180 more");
  });
});
