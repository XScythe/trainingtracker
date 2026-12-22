// test-inputs: none
import { describe, expect, it } from "vitest";
import { COVERAGE_GATES, gateFailures, parseLcov, unloaded } from "../../scripts/coverage-gates";

const record = (file: string, lines: number, linesHit: number, functions: number, functionsHit: number) =>
  `TN:\nSF:${file}\nFNF:${functions}\nFNH:${functionsHit}\nLF:${lines}\nLH:${linesHit}\nend_of_record\n`;

describe("coverage gates", () => {
  it("reads each file's line and function counts from lcov", () => {
    expect(parseLcov(record("src/domain/a.ts", 10, 9, 4, 3))).toEqual([
      { file: "src/domain/a.ts", lines: 10, linesHit: 9, functions: 4, functionsHit: 3 },
    ]);
  });

  it("gates a folder as a whole, so a well-covered file carries a poorly covered one", () => {
    const covered = parseLcov(record("src/domain/a.ts", 90, 90, 9, 9) + record("src/domain/b.ts", 10, 1, 1, 1));
    const gated = (glob: string) => (glob.startsWith("src/domain") ? ["src/domain/a.ts", "src/domain/b.ts"] : []);
    expect(gateFailures(covered, gated, () => "")).toEqual([]);
  });

  it("fails a folder below its line or function threshold", () => {
    const covered = parseLcov(record("src/data/a.ts", 10, 7, 10, 7));
    const gated = (glob: string) => (glob.startsWith("src/data") ? ["src/data/a.ts"] : []);
    const data = COVERAGE_GATES.find((g) => g.glob.startsWith("src/data"))!;
    expect(gateFailures(covered, gated, () => "")).toEqual([
      `${data.glob}: 70.00% lines, below ${data.lines}%`,
      `${data.glob}: 70.00% functions, below ${data.functions}%`,
    ]);
  });

  it("counts a gated file no test loads as uncovered", () => {
    const gated = (glob: string) => (glob.startsWith("src/domain") ? ["src/domain/untested.ts"] : []);
    const source = "export function f() {\n  return 1;\n}\n";
    expect(unloaded("src/domain/untested.ts", source).lines).toBeGreaterThan(0);
    expect(gateFailures([], gated, () => source)).toHaveLength(1);
  });

  it("does not count a file that holds only types", () => {
    expect(unloaded("src/domain/types.ts", "/** A kind. */\nexport type Kind = 'a' | 'b';\n").lines).toBe(0);
  });
});
