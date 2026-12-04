import { describe, expect, test } from "bun:test";
import { capOutput, quickChecks, report, runCheck } from "../../scripts/check";

describe("check runner", () => {
  test("passing checks print only a timing line", () => {
    const { text, ok } = report([{ name: "lint", command: ["x"], code: 0, output: "noise", ms: 1200 }], 1300);
    expect(ok).toBe(true);
    expect(text).not.toContain("noise");
    expect(text.split("\n")).toHaveLength(1);
    expect(text).toContain("1.3s");
  });

  test("a failing check prints capped output and the re-run command", () => {
    const output = Array.from({ length: 100 }, (_, i) => `line ${i}`).join("\n");
    const { text, ok } = report([{ name: "jest", command: ["bunx", "jest"], code: 1, output, ms: 10 }], 20);
    expect(ok).toBe(false);
    expect(text).toContain("Re-run: bunx jest");
    expect(text).toContain("line 0");
    expect(text).not.toContain("line 99");
    expect(text).toContain("more lines hidden");
  });

  test("capOutput leaves short output alone", () => {
    expect(capOutput("a\nb\n")).toBe("a\nb");
  });

  test("runCheck captures exit code and output", async () => {
    const r = await runCheck({ name: "t", command: ["sh", "-c", "echo hi; exit 3"] });
    expect(r.code).toBe(3);
    expect(r.output).toContain("hi");
  });

  test("quick checks lint only changed lintable files", () => {
    const names = quickChecks(["a.ts", "README.md"]).find((c) => c.name === "lint");
    expect(names?.command).toContain("a.ts");
    expect(names?.command).not.toContain("README.md");
    expect(quickChecks(["README.md"]).some((c) => c.name === "lint")).toBe(false);
  });
});
