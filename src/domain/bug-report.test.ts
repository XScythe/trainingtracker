import { describe, expect, it } from "vitest";
import {
  BUG_REPORT_MARKER,
  captureError,
  formatAppState,
  issueFor,
  redactAppState,
  type AppStateFacts,
  type CapturedError,
  type Issue,
} from "./bug-report";

const facts = (overrides: Partial<AppStateFacts> = {}): AppStateFacts => ({
  appVersion: "0.1.0",
  build: "7",
  schemaVersion: 10,
  route: { segments: ["sessions", "[id]"], paramNames: ["id"] },
  rowCounts: { sessions: 3, set_logs: 41 },
  sessionInProgress: true,
  platform: "android",
  osVersion: "35",
  errors: [],
  ...overrides,
});

/** The one line the state keeps of an error with this message. */
const redacted = (message: string, name = "Error") => redactAppState(facts({ errors: [{ name, message }] })).errors[0];

describe("redactAppState", () => {
  it("keeps versions, platform, row counts and whether a Session is in progress", () => {
    const text = formatAppState(redactAppState(facts()));
    expect(text).toContain("App version: 0.1.0 (build 7)");
    expect(text).toContain("Schema migration: 10");
    expect(text).toContain("Platform: android, OS version 35");
    expect(text).toContain("Session in progress: yes");
    expect(text).toContain("- sessions: 3");
    expect(text).toContain("- set_logs: 41");
    expect(text).toContain("Recent errors: none");
  });

  it.each([
    [["index"], [], "/"],
    [[], [], "/"],
    [["exercises"], [], "/exercises"],
    [["sessions", "[id]", "add-cardio"], ["id"], "/sessions/<id>/add-cardio"],
    [["sessions", "[id]", "swap"], ["id", "sessionExerciseId"], "/sessions/<id>/swap?sessionExerciseId=<id>"],
    [["sessions", "start"], ["workoutTemplateId"], "/sessions/start?workoutTemplateId=<id>"],
  ])("shows the route of %j with params %j as %s", (segments, paramNames, route) => {
    expect(redactAppState(facts({ route: { segments, paramNames } })).route).toBe(route);
  });

  it("replaces a segment or parameter name that is not one the app writes", () => {
    const route = { segments: ["exercises", "Barbell_Squat", "8c1f"], paramNames: ["Upper A", "_internal"] };
    expect(redactAppState(facts({ route })).route).toBe("/exercises/<id>/<id>");
  });

  // Nothing of a message is copied, so these inputs, once redacted piece by piece, all become the same fixed line.
  it.each([
    "a load of 102.5 kg for 8 reps",
    'no Program "Summer Cut"',
    "note 'left knee hurts' is too long",
    "name `Garage` taken",
    "note “bad sleep” saved",
    "Farmer's Walk is 'Farmer's Walk'",
    'bad JSON: "{"name":"Garage"}" here',
    'unterminated "left knee',
    "no Session 3f2b8a10-9c4d-4e21-8f6a-1b2c3d4e5f60",
    "started Tuesday, December 8 2026",
    "started Tue Dec 08 2026 18:30:00",
    "no Exercise Barbell_Squat in garage gym (Left knee)",
    "Q",
    "empezó el martes, 8 de diciembre",
    "Name „Keller“ ist vergeben",
    "名前「地下室」は使用中です",
    "load ١٠٢٫٥ x ８",
    "x".repeat(500),
    "",
  ])("withholds the message %j", (message) => {
    expect(redacted(message)).toBe("Error: message withheld");
  });

  it.each([
    ["Failed query: update\nparams: Garage,102.5,left knee", "database query failed"],
    ["Failed query: insert params: Garage constraint failed", "database query failed"],
    ["Error code 19: UNIQUE constraint failed: gym_profiles.name", "database constraint failed"],
    ["Error code 5: database is locked", "database is locked"],
    ["Cannot read property 'Garage' of undefined", "read a property of undefined or null"],
    ["Cannot read properties of null (reading 'Garage')", "read a property of undefined or null"],
    ["undefined is not an object (evaluating 'garage.name')", "read a property of undefined or null"],
    ["garage.open is not a function", "called something that is not a function"],
    ["Maximum call stack size exceeded", "maximum call stack size exceeded"],
    ["Out of memory", "out of memory"],
    ["Network request failed", "network request failed"],
    ["JSON Parse error: Unexpected character: G", "invalid JSON"],
    ["Unexpected token G in JSON at position 4", "invalid JSON"],
  ])("summarizes %j as %s", (message, summary) => {
    expect(redacted(message)).toBe(`Error: ${summary}`);
  });

  it.each(["Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "URIError", "EvalError", "AggregateError", "Thrown"])(
    "keeps the error kind %s",
    (name) => {
      expect(redacted("boom", name)).toBe(`${name}: message withheld`);
    },
  );

  it.each(["Garage Gym", "Q", "TypeError: Garage", "typeerror", "", "toString", "__proto__"])(
    "calls an error named %j plainly Error",
    (name) => {
      expect(redacted("boom", name)).toBe("Error: message withheld");
    },
  );
});

describe("captureError", () => {
  it("keeps the last 20 errors, newest first", () => {
    let errors: CapturedError[] = [];
    for (let i = 0; i < 25; i += 1) errors = captureError(errors, new TypeError(`failure ${i}`));
    expect(errors).toHaveLength(20);
    expect(errors[0]).toEqual({ name: "TypeError", message: "failure 24" });
    expect(errors[19]).toEqual({ name: "TypeError", message: "failure 5" });
  });

  it("records what was thrown that is not an Error without reading inside an object", () => {
    expect(captureError([], "boom")).toEqual([{ name: "Thrown", message: "boom" }]);
    expect(captureError([], { note: "left knee" })).toEqual([{ name: "Thrown", message: "a value of type object" }]);
    expect(captureError([], null)).toEqual([{ name: "Thrown", message: "a value of type object" }]);
  });

  it("records an Error whose name or message is not text as empty", () => {
    const odd = Object.assign(new Error(), { name: { note: "left knee" }, message: 137.5 });
    expect(captureError([], odd)).toEqual([{ name: "", message: "" }]);
    expect(redactAppState(facts({ errors: captureError([], odd) })).errors).toEqual(["Error: message withheld"]);
  });
});

describe("issueFor", () => {
  const appState = redactAppState(facts());
  const report = { description: "The timer stops & resets?", expected: "It keeps running = always #1", screenshot: true, appState };
  const params = (url: string) => new URL(url).searchParams;
  /** The link as a browser serializes it is the link, it is short enough, and it carries the title and body back. */
  const expectSound = (issue: Issue) => {
    expect(new URL(issue.url).href).toBe(issue.url);
    expect(issue.url.length).toBeLessThan(8000);
    expect(params(issue.url).get("title")).toBe(issue.title);
    expect(params(issue.url).get("body")).toBe(issue.body);
  };

  it("prefills a correctly encoded new issue with title and body", () => {
    const issue = issueFor(report);
    expect(issue.url.startsWith("https://github.com/XScythe/trainingtracker/issues/new?")).toBe(true);
    expect(issue.url).not.toMatch(/[ \n#']/);
    expectSound(issue);
    expect(issue.title).toBe("The timer stops & resets?");
    expect(issue.body).toContain("## Description\n\nThe timer stops & resets?");
    expect(issue.body).toContain("## Expected\n\nIt keeps running = always #1");
    expect(issue.body).toContain("## Screenshot");
    expect(issue.body).toContain("## App state");
    expect(issue.body).toContain("Schema migration: 10");
  });

  // GitHub 404s a `labels` link for a reporter who may not label, so the labels come from a workflow that reads the mark.
  it.each([true, false].flatMap((screenshot) => [appState, null].map((state) => [screenshot, state] as const)))(
    "asks for no permission in the link, and marks the body for labelling (screenshot %s, state %o)",
    (screenshot, state) => {
      const issue = issueFor({ ...report, screenshot, appState: state });
      expect([...params(issue.url).keys()]).toEqual(["title", "body"]);
      expect(issue.body.endsWith(`\n\n${BUG_REPORT_MARKER}`)).toBe(true);
    },
  );

  it("leaves out what is blank or not included", () => {
    const issue = issueFor({ description: "Stops", expected: "  ", screenshot: false, appState: null });
    expect(issue.body).toBe(`## Description\n\nStops\n\n${BUG_REPORT_MARKER}`);
  });

  it("titles the issue with the description's first line, cut short", () => {
    expect(issueFor({ ...report, description: "\n  Timer stops \nand more" }).title).toBe("Timer stops");
    expect(issueFor({ ...report, description: "y".repeat(300) }).title).toBe(`${"y".repeat(80)}…`);
  });

  // Newest first, told apart by a letter, from A (the newest) to T (the oldest).
  const errors = Array.from({ length: 20 }, (_, i) => `Error: ${String.fromCharCode(65 + i).repeat(3)} ${"é ".repeat(80)}`);
  const long = { ...appState, errors };
  const kept = (issue: Issue) => issue.body.split("\n").filter((line) => line.startsWith("- Error:")).length;
  const SHORTENED = "Text shortened to keep the link under GitHub's length limit.";
  const leftOut = (count: number) => `${count} older errors left out to keep the link under GitHub's length limit.`;
  const apostrophes = "Can't read 'item'. ".repeat(600);

  const paths = {
    untrimmed: {
      report: {
        ...report,
        description: "Can't read 'item'.",
        expected: "It's read",
        appState: { ...appState, errors: errors.slice(0, 2) },
      },
      check: (issue: Issue) => {
        expect(kept(issue)).toBe(2);
        expect(issue.body).not.toContain("left out");
        expect(issue.body).not.toContain(SHORTENED);
        expect(issue.body).toContain("Can't read 'item'.");
      },
    },
    "oldest errors left out": {
      report: { ...report, appState: long },
      check: (issue: Issue) => {
        expect(kept(issue)).toBeGreaterThan(0);
        expect(kept(issue)).toBeLessThan(20);
        expect(issue.body).toContain("Error: AAA");
        expect(issue.body).not.toContain("Error: TTT");
        expect(issue.body).toContain(leftOut(20 - kept(issue)));
        expect(issue.body).not.toContain(SHORTENED);
        expect(issue.body).toContain("The timer stops & resets?");
        expect(issue.body).toContain("It keeps running = always #1");
      },
    },
    "every error left out, no text cut": {
      report: { ...report, description: "d".repeat(7150), appState: long },
      check: (issue: Issue) => {
        expect(kept(issue)).toBe(0);
        expect(issue.body).toContain(leftOut(20));
        expect(issue.body).not.toContain(SHORTENED);
        expect(issue.body).toContain("d".repeat(7150));
      },
    },
    "expectation shortened": {
      report: { ...report, expected: apostrophes, appState: long },
      check: (issue: Issue) => {
        expect(issue.body).toContain(leftOut(20));
        expect(issue.body).toContain(SHORTENED);
        expect(issue.body).toContain("The timer stops & resets?");
        expect(issue.body).toContain("## Expected\n\nCan't read");
        expect(issue.body).not.toContain(apostrophes.trim());
      },
    },
    "description shortened": {
      report: { ...report, description: apostrophes, appState: long },
      check: (issue: Issue) => {
        expect(issue.body).toContain(leftOut(20));
        expect(issue.body).toContain(SHORTENED);
        expect(issue.body).not.toContain("## Expected");
        expect(issue.body).toContain("## Description\n\nCan't read");
        expect(issue.body).toContain("Schema migration: 10");
      },
    },
  };

  describe.each(Object.entries(paths))("%s", (_, path) => {
    it.each([
      [true, true],
      [true, false],
      [false, true],
      [false, false],
    ])("stays sound with screenshot %s and app state %s", (screenshot, withState) => {
      const issue = issueFor({ ...path.report, screenshot, appState: withState ? path.report.appState : null });
      expectSound(issue);
      expect(issue.body.includes("## Screenshot")).toBe(screenshot);
      expect(issue.body.includes("## App state")).toBe(withState);
      if (withState && screenshot) path.check(issue);
    });
  });

  // Every printable ASCII character, and what takes several bytes or code units, at lengths on both sides of the limit.
  const characters = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), "\n", "\t", "é", "’", "名", "🏋", "\uD83C"];

  it.each(characters)("stays sound for a text made of %j at every length near the limit", (character) => {
    const perCharacter =
      issueFor({ ...report, description: `a${character.repeat(100)}a` }).url.length - issueFor({ ...report, description: "aa" }).url.length;
    const atLimit = Math.floor(7500 / Math.max(1, perCharacter / 100));
    // The lengths do reach the limit: the longest has to be shortened.
    expect(issueFor({ ...report, description: `a${character.repeat(atLimit * 2)}a`, appState: long }).body).toContain(SHORTENED);
    for (const length of [atLimit - 40, atLimit, atLimit + 40, atLimit * 2]) {
      expectSound(issueFor({ ...report, description: `a${character.repeat(length)}a`, appState: long }));
      expectSound(issueFor({ ...report, expected: `a${character.repeat(length)}a`, appState: long }));
    }
  });

  it("stays sound at every length across the first point of trimming", () => {
    const bodies = new Set<boolean>();
    for (let length = 7000; length < 7700; length += 1) {
      const issue = issueFor({ ...report, description: "y".repeat(length), appState: long });
      expectSound(issue);
      bodies.add(issue.body.includes(SHORTENED));
    }
    // Both sides of the point where text starts to be cut.
    expect([...bodies].sort()).toEqual([false, true]);
  });

  it("survives half of a surrogate pair in what was typed", () => {
    expect(issueFor({ ...report, description: "bad \uD83C text" }).title).toBe("bad � text");
  });

  it("lists the newest error first and says nothing about trimming when all fit", () => {
    const { body } = issueFor({ ...report, appState: { ...appState, errors: ["Error: new", "Error: old"] } });
    expect(body).toContain("- Error: new\n- Error: old");
    expect(body).not.toContain("left out");
  });

  it("says what is unknown when the database could not be read", () => {
    const { body } = issueFor({
      ...report,
      appState: redactAppState(facts({ schemaVersion: null, rowCounts: null, sessionInProgress: null })),
    });
    expect(body).toContain("Schema migration: unknown");
    expect(body).toContain("Session in progress: unknown");
    expect(body).toContain("Rows per table: unknown");
  });
});
