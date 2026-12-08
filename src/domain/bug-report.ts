/**
 * What a bug report sends about the app. The repository and its issues are public, so the state is built from a short
 * list of facts that hold nothing the user entered, and the captured errors are redacted before they are shown.
 */

const NEW_ISSUE_URL = "https://github.com/XScythe/trainingtracker/issues/new";
const LABELS = "bug,needs-triage";
/** The prefilled link stays shorter than this, or GitHub refuses it. */
const MAX_URL_LENGTH = 8000;
const MAX_ERRORS = 20;
const MAX_ERROR_LENGTH = 200;
const MAX_TITLE_LENGTH = 80;
const LIMIT_REASON = "to keep the link under GitHub's length limit.";

export interface CapturedError {
  name: string;
  message: string;
}

/** The ring buffer of captured errors, newest first, with this one added. */
export function captureError(errors: readonly CapturedError[], thrown: unknown): CapturedError[] {
  let captured: CapturedError;
  if (thrown instanceof Error) captured = { name: thrown.name, message: thrown.message };
  // An object may carry anything the user entered, so only its type is kept.
  else captured = { name: "Thrown", message: typeof thrown === "string" ? thrown : `a value of type ${typeof thrown}` };
  return [captured, ...errors].slice(0, MAX_ERRORS);
}

export interface AppStateFacts {
  appVersion: string;
  build: string;
  /** How many schema migrations the database has had. */
  schemaVersion: number;
  /** The route as its file segments, e.g. `["sessions", "[id]"]`, and the names of its parameters. */
  route: { segments: readonly string[]; paramNames: readonly string[] };
  rowCounts: Record<string, number>;
  sessionInProgress: boolean;
  platform: string;
  osVersion: string;
  /** Newest first. */
  errors: readonly CapturedError[];
  /** Names, notes and ids the app holds, removed from error messages wherever they appear. Never shown. */
  personalTexts: readonly string[];
}

export interface RedactedAppState extends Pick<
  AppStateFacts,
  "appVersion" | "build" | "schemaVersion" | "rowCounts" | "sessionInProgress" | "platform" | "osVersion"
> {
  route: string;
  /** One redacted line each, newest first. */
  errors: string[];
}

function redactRoute({ segments, paramNames }: AppStateFacts["route"]): string {
  const inPath = new Set<string>();
  const path = segments
    // The home screen's file, and route groups, which are not part of a path.
    .filter((segment) => segment !== "index" && !segment.startsWith("("))
    .map((segment) => {
      const dynamic = /^\[(?:\.\.\.)?(.+)\]$/.exec(segment);
      if (dynamic) inPath.add(dynamic[1]);
      // The app's own route files are lower-case words; anything else may be a value.
      return !dynamic && /^[a-z+-]+$/.test(segment) ? segment : "<id>";
    });
  const query = paramNames.filter((name) => /^[A-Za-z]+$/.test(name) && !inPath.has(name)).map((name) => `${name}=<id>`);
  return `/${path.join("/")}${query.length > 0 ? `?${query.join("&")}` : ""}`;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const LETTER = "A-Za-z0-9\\u00C0-\\u024F";

/** Matches any of the texts as whole words, longest first so a name is not cut by a shorter one inside it. */
function anyOf(texts: readonly string[]): RegExp | null {
  const words = [...new Set(texts.map((text) => text.trim()).filter((text) => text.length > 1))].sort((a, b) => b.length - a.length);
  if (words.length === 0) return null;
  return new RegExp(`(?<![${LETTER}])(?:${words.map(escapeRegExp).join("|")})(?![${LETTER}])`, "gi");
}

/**
 * Each from the first opening quote to the last closing one on the line, so that quotes inside quotes never leave a
 * value between them; without a closing quote, to the end of the line. An apostrophe inside a word is not a quote.
 */
const QUOTED = [
  /"(?:.*"|.*$)/g,
  /`(?:.*`|.*$)/g,
  /[“«](?:.*[”»]|.*$)/g,
  new RegExp(`(?<![${LETTER}])['‘](?:.*['’](?![${LETTER}])|.*$)`, "g"),
];

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*";
const DATE_WORDS = new RegExp(
  `\\b(?:Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?|Sun)(?:day)?\\b|\\b${MONTH}(?=\\.?,?\\s*\\d)|(?<=\\d\\s)${MONTH}`,
  "g",
);
const NUMBER = /\d+(?:[.,:/-]\d+)*/g;

const cut = (text: string, length: number) => {
  const characters = Array.from(text);
  return characters.length > length ? `${characters.slice(0, length).join("")}…` : text;
};

function redactError({ name, message }: CapturedError, personal: RegExp | null): string {
  // A failed query's message lists its parameter values after the query: names, notes, loads.
  const [firstLine] = message.split(/\r?\n|\bparams:/);
  let text = `${name}: ${firstLine.trim()}`;
  if (personal) text = text.replace(personal, "<text>");
  text = text.replace(UUID, "<id>");
  for (const quoted of QUOTED) text = text.replace(quoted, "<text>");
  return cut(text.replace(DATE_WORDS, "<date>").replace(NUMBER, "<n>"), "Error: ".length + MAX_ERROR_LENGTH);
}

export function redactAppState(facts: AppStateFacts): RedactedAppState {
  const personal = anyOf(facts.personalTexts);
  return {
    appVersion: facts.appVersion,
    build: facts.build,
    schemaVersion: facts.schemaVersion,
    route: redactRoute(facts.route),
    rowCounts: { ...facts.rowCounts },
    sessionInProgress: facts.sessionInProgress,
    platform: facts.platform,
    osVersion: facts.osVersion,
    errors: facts.errors.slice(0, MAX_ERRORS).map((error) => redactError(error, personal)),
  };
}

/** The state as text, keeping only the `keep` newest errors. */
export function formatAppState(state: RedactedAppState, keep = state.errors.length): string {
  const trimmed = state.errors.length - keep;
  return [
    `App version: ${state.appVersion} (build ${state.build})`,
    `Schema migration: ${state.schemaVersion}`,
    `Platform: ${state.platform}, OS version ${state.osVersion}`,
    `Route: ${state.route}`,
    `Session in progress: ${state.sessionInProgress ? "yes" : "no"}`,
    "Rows per table:",
    ...Object.entries(state.rowCounts).map(([table, rows]) => `- ${table}: ${rows}`),
    state.errors.length === 0 ? "Recent errors: none" : "Recent errors, newest first:",
    ...state.errors.slice(0, keep).map((error) => `- ${error}`),
    ...(trimmed > 0 ? [`${trimmed} older errors left out ${LIMIT_REASON}`] : []),
  ].join("\n");
}

export interface BugReport {
  description: string;
  expected: string;
  /** Whether a screenshot is to be attached to the issue. */
  screenshot: boolean;
  /** Null when the user leaves the app state out. */
  appState: RedactedAppState | null;
}

export interface Issue {
  title: string;
  body: string;
  url: string;
}

/** Half of a surrogate pair cannot be encoded into a link. */
const wellFormed = (text: string) => text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�");

function compose(report: BugReport, keepErrors: number, shortened: boolean): Issue {
  const description = report.description.trim();
  const expected = report.expected.trim();
  const title = cut(description.split("\n")[0].trim(), MAX_TITLE_LENGTH);
  const body = [
    `## Description\n\n${description}`,
    ...(expected ? [`## Expected\n\n${expected}`] : []),
    ...(shortened ? [`_Text shortened ${LIMIT_REASON}_`] : []),
    ...(report.screenshot ? ["## Screenshot\n\nAttach here the screenshot saved on the phone."] : []),
    ...(report.appState ? [`## App state\n\n\`\`\`text\n${formatAppState(report.appState, keepErrors)}\n\`\`\``] : []),
  ].join("\n\n");
  const query = Object.entries({ title, body, labels: LABELS }).map(([key, value]) => `${key}=${encodeURIComponent(value)}`);
  return { title, body, url: `${NEW_ISSUE_URL}?${query.join("&")}` };
}

const fits = (issue: Issue) => issue.url.length < MAX_URL_LENGTH;

/** The longest start of `text`, in whole characters, whose issue fits; null when even none of it does. */
function longestFitting(text: string, issueWith: (start: string) => Issue): Issue | null {
  const characters = Array.from(text);
  let best: Issue | null = null;
  let low = 0;
  let high = characters.length;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const issue = issueWith(characters.slice(0, middle).join(""));
    if (fits(issue)) {
      best = issue;
      low = middle + 1;
    } else high = middle - 1;
  }
  return best;
}

/**
 * The new issue to open. When its link would be too long, the oldest errors are left out first, then the expectation is
 * shortened, then the description; the body says what was cut.
 */
export function issueFor(typed: BugReport): Issue {
  const report = { ...typed, description: wellFormed(typed.description), expected: wellFormed(typed.expected) };
  for (let keep = report.appState?.errors.length ?? 0; keep >= 0; keep -= 1) {
    const issue = compose(report, keep, false);
    if (fits(issue)) return issue;
  }
  return (
    longestFitting(report.expected, (expected) => compose({ ...report, expected }, 0, true)) ??
    longestFitting(report.description, (description) => compose({ ...report, description, expected: "" }, 0, true)) ??
    compose({ ...report, description: "", expected: "" }, 0, true)
  );
}
