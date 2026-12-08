import { describe, expect, it } from "vitest";
import { captureError, formatAppState, issueFor, redactAppState, type AppStateFacts, type CapturedError } from "./bug-report";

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
  personalTexts: [],
  ...overrides,
});

/** The one line the state keeps of an error with this message. */
const redacted = (message: string, personalTexts: string[] = []) =>
  redactAppState(facts({ errors: [{ name: "Error", message }], personalTexts })).errors[0];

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

  it.each([
    ["a load of 102.5 kg for 8 reps", "a load of <n> kg for <n> reps"],
    ['no Program "Summer Cut"', "no Program <text>"],
    ["note 'left knee hurts' is too long", "note <text> is too long"],
    ["name `Garage` taken", "name <text> taken"],
    ["note “bad sleep” saved", "note <text> saved"],
    ["can't read property 'Garage' of undefined", "can't read property <text> of undefined"],
    ["Farmer's Walk is 'Farmer's Walk'", "Farmer's Walk is <text>"],
    ['bad JSON: "{"name":"Garage"}" here', "bad JSON: <text> here"],
    ['unterminated "left knee', "unterminated <text>"],
    ["no Session 3f2b8a10-9c4d-4e21-8f6a-1b2c3d4e5f60", "no Session <id>"],
    ["started Tuesday, December 8 2026", "started <date>, <date> <n> <n>"],
    ["started Tue Dec 08 2026 18:30:00", "started <date> <date> <n> <n> <n>"],
    ["Failed query: update\nparams: Garage,102.5,left knee", "Failed query: update"],
    ["Failed query: insert params: Garage", "Failed query: insert"],
  ])("redacts %j", (message, expected) => {
    expect(redacted(message)).toBe(`Error: ${expected}`);
  });

  it("replaces names, notes and ids the app holds even when the error does not quote them", () => {
    expect(redacted("no Exercise Barbell_Squat in garage gym (Left knee)", ["Barbell_Squat", "Garage Gym", "left knee", ""])).toBe(
      "Error: no Exercise <text> in <text> (<text>)",
    );
    // Only whole words: a short name must not eat the middle of others.
    expect(redacted("a curl is not curly", ["Curl"])).toBe("Error: a <text> is not curly");
  });

  it("cuts a very long message", () => {
    expect(redacted("x".repeat(500))).toBe(`Error: ${"x".repeat(200)}…`);
  });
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
});

describe("issueFor", () => {
  const appState = redactAppState(facts());
  const report = { description: "The timer stops & resets?", expected: "It keeps running = always #1", screenshot: true, appState };
  const params = (url: string) => new URL(url).searchParams;

  it("prefills a correctly encoded new issue with title, body and labels", () => {
    const issue = issueFor(report);
    expect(issue.url.startsWith("https://github.com/XScythe/trainingtracker/issues/new?")).toBe(true);
    expect(issue.url).not.toMatch(/[ \n#]/);
    expect(params(issue.url).get("title")).toBe("The timer stops & resets?");
    expect(params(issue.url).get("body")).toBe(issue.body);
    expect(params(issue.url).get("labels")).toBe("bug,needs-triage");
    expect(issue.body).toContain("## Description\n\nThe timer stops & resets?");
    expect(issue.body).toContain("## Expected\n\nIt keeps running = always #1");
    expect(issue.body).toContain("## Screenshot");
    expect(issue.body).toContain("## App state");
    expect(issue.body).toContain("Schema migration: 10");
  });

  it("leaves out what is blank or not included", () => {
    const issue = issueFor({ description: "Stops", expected: "  ", screenshot: false, appState: null });
    expect(issue.body).toBe("## Description\n\nStops");
  });

  it("titles the issue with the description's first line, cut short", () => {
    expect(issueFor({ ...report, description: "\n  Timer stops \nand more" }).title).toBe("Timer stops");
    expect(issueFor({ ...report, description: "y".repeat(300) }).title).toBe(`${"y".repeat(80)}…`);
  });

  // Newest first, told apart by a letter, from A (the newest) to T (the oldest); accented text takes several times its length in a link.
  const errors = Array.from({ length: 20 }, (_, i) => ({
    name: "Error",
    message: `${String.fromCharCode(65 + i).repeat(3)} ${"é ".repeat(80)}`,
  }));
  const long = redactAppState(facts({ errors }));

  it("stays under 8000 characters with a long error list, trimming the oldest errors and saying so", () => {
    const issue = issueFor({ ...report, appState: long });
    expect(issue.url.length).toBeLessThan(8000);
    expect(issue.body).toContain("Error: AAA");
    expect(issue.body).not.toContain("Error: TTT");
    const kept = issue.body.split("\n").filter((line) => line.startsWith("- Error:")).length;
    expect(kept).toBeGreaterThan(0);
    expect(issue.body).toContain(`${20 - kept} older errors left out to keep the link under GitHub's length limit.`);
    expect(issue.body).toContain("The timer stops & resets?");
  });

  it("lists the newest error first and says nothing about trimming when all fit", () => {
    const state = redactAppState(
      facts({
        errors: [
          { name: "Error", message: "new" },
          { name: "Error", message: "old" },
        ],
      }),
    );
    const { body } = issueFor({ ...report, appState: state });
    expect(body).toContain("- Error: new\n- Error: old");
    expect(body).not.toContain("left out");
  });

  it("shortens a huge description only after every error has gone, and says so", () => {
    const issue = issueFor({ ...report, description: "🏋".repeat(4000), appState: long });
    expect(issue.url.length).toBeLessThan(8000);
    expect(issue.body).toContain("20 older errors left out");
    expect(issue.body).toContain("Text shortened to keep the link under GitHub's length limit.");
    expect(issue.body).toContain("Schema migration: 10");
    expect(params(issue.url).get("body")).toBe(issue.body);
  });

  it("shortens a huge expectation before the description", () => {
    const issue = issueFor({ ...report, expected: "z ".repeat(6000) });
    expect(issue.url.length).toBeLessThan(8000);
    expect(issue.body).toContain("The timer stops & resets?");
    expect(issue.body).toContain("Text shortened");
  });

  it("survives half of a surrogate pair in what was typed", () => {
    expect(issueFor({ ...report, description: "bad \uD83C text" }).title).toBe("bad � text");
  });
});
