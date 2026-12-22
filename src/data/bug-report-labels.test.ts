// test-inputs: .github/workflows/label-bug-reports.yml
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BUG_REPORT_MARKER, issueFor, redactAppState } from "../domain/bug-report";

const workflow = fs.readFileSync(path.join(__dirname, "..", "..", ".github", "workflows", "label-bug-reports.yml"), "utf8");

/** What the workflow's one step asks `gh` to do, run with a `gh` that only writes down its arguments. */
function ghArguments(): string[] {
  const script = /^ {6}- run: (.+)$/m.exec(workflow)![1];
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "label-bug-reports-"));
  try {
    fs.writeFileSync(path.join(bin, "gh"), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, REPO: "owner/repo", ISSUE: "7" };
    return execFileSync("sh", ["-c", script], { env, encoding: "utf8" }).trim().split("\n");
  } finally {
    fs.rmSync(bin, { recursive: true, force: true });
  }
}

describe("labelling the app's bug reports on GitHub", () => {
  it("runs when an issue is opened carrying the mark the app writes", () => {
    expect(workflow).toMatch(/^on:\n {2}issues:\n {4}types: \[opened\]\n/m);
    expect(workflow).toContain(`if: contains(github.event.issue.body, '${BUG_REPORT_MARKER}')`);
  });

  it("adds both labels to that issue, with the repository's own token", () => {
    expect(ghArguments()).toEqual([
      "api",
      "--silent",
      "repos/owner/repo/issues/7/labels",
      "-f",
      "labels[]=bug",
      "-f",
      "labels[]=needs-triage",
    ]);
    expect(workflow).toContain("issues: write");
    expect(workflow).toContain("GH_TOKEN: ${{ github.token }}");
    expect(workflow).toContain("ISSUE: ${{ github.event.issue.number }}");
  });

  it("finds the mark in every body the app can write, trimmed ones too", () => {
    const appState = redactAppState({
      appVersion: "0.1.0",
      build: "7",
      schemaVersion: 10,
      route: { segments: [], paramNames: [] },
      rowCounts: {},
      sessionInProgress: false,
      platform: "android",
      osVersion: "35",
      errors: [],
    });
    for (const description of ["Stops", "Stops ".repeat(5000), "```\nunclosed fence", "<!-- unclosed comment"]) {
      for (const screenshot of [true, false]) {
        for (const state of [appState, null]) {
          const { url } = issueFor({ description, expected: description, screenshot, appState: state });
          expect(new URL(url).searchParams.get("body")).toContain(BUG_REPORT_MARKER);
        }
      }
    }
  });
});
