/**
 * What a bug report sends about the app. The repository and its issues are public, so the state is built from a short
 * list of facts that hold nothing the user entered. A captured error's message may hold anything, so none of it is
 * sent: an error is listed as its kind and a summary, both written here.
 */

const NEW_ISSUE_URL = "https://github.com/XScythe/trainingtracker/issues/new";
/**
 * Marks a body as written by the app, for `.github/workflows/label-bug-reports.yml` to label. The link itself names no
 * labels: GitHub refuses such a link to a reporter who may not label issues.
 */
export const BUG_REPORT_MARKER = "<!-- trainingtracker:bug-report -->";
/** The prefilled link stays shorter than this, or GitHub refuses it. */
const MAX_URL_LENGTH = 8000;
const MAX_ERRORS = 20;
const MAX_TITLE_LENGTH = 80;
const LIMIT_REASON = "to keep the link under GitHub's length limit.";

export interface CapturedError {
  name: string;
  message: string;
}

/** The ring buffer of captured errors, newest first, with this one added. */
export function captureError(errors: readonly CapturedError[], thrown: unknown): CapturedError[] {
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  let captured: CapturedError;
  if (thrown instanceof Error) captured = { name: text(thrown.name), message: text(thrown.message) };
  // An object may carry anything the user entered, so only its type is kept.
  else captured = { name: "Thrown", message: typeof thrown === "string" ? thrown : `a value of type ${typeof thrown}` };
  return [captured, ...errors].slice(0, MAX_ERRORS);
}

export interface AppStateFacts {
  appVersion: string;
  build: string;
  /** How many schema migrations the database has had; null, like the two below, when the database cannot be read. */
  schemaVersion: number | null;
  /** The route as its file segments, e.g. `["sessions", "[id]"]`, and the names of its parameters. */
  route: { segments: readonly string[]; paramNames: readonly string[] };
  rowCounts: Record<string, number> | null;
  sessionInProgress: boolean | null;
  platform: string;
  osVersion: string;
  /** Newest first. */
  errors: readonly CapturedError[];
}

export interface RedactedAppState extends Pick<
  AppStateFacts,
  "appVersion" | "build" | "schemaVersion" | "rowCounts" | "sessionInProgress" | "platform" | "osVersion"
> {
  route: string;
  /** One line each, newest first: a kind and a summary from this file. */
  errors: string[];
}

function redactRoute({ segments, paramNames }: AppStateFacts["route"]): string {
  const inPath = new Set<string>();
  const path = segments
    // The home screen's file, and route groups, which are not part of a path.
    .filter((segment) => segment !== "index" && !segment.startsWith("("))
    .map((segment) => {
      const dynamic = /^\[(?:\.\.\.)?(.+)\]$/.exec(segment);
      if (dynamic?.[1] !== undefined) inPath.add(dynamic[1]);
      // The app's own route files are lower-case words; anything else may be a value.
      return !dynamic && /^[a-z+-]+$/.test(segment) ? segment : "<id>";
    });
  const query = paramNames.filter((name) => /^[A-Za-z]+$/.test(name) && !inPath.has(name)).map((name) => `${name}=<id>`);
  return `/${path.join("/")}${query.length > 0 ? `?${query.join("&")}` : ""}`;
}

const KINDS: readonly string[] = [
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "URIError",
  "EvalError",
  "AggregateError",
  // What `captureError` calls a thrown value that is not an Error.
  "Thrown",
];

/** The failures a message can be recognised as, tried in order. The message picks the summary; none of it is sent. */
const SUMMARIES: readonly [RegExp, string][] = [
  // First: the query's parameters follow it, and must not decide the summary.
  [/^Failed query:/, "database query failed"],
  [/constraint failed/i, "database constraint failed"],
  [/database (?:table )?is locked/i, "database is locked"],
  // The property's name may be a value of several lines.
  [/^Cannot read propert(?:y|ies) .*of (?:undefined|null)|^(?:undefined|null) is not an object/s, "read a property of undefined or null"],
  [/is not a function/, "called something that is not a function"],
  [/^Maximum call stack size exceeded/, "maximum call stack size exceeded"],
  [/^Out of memory/i, "out of memory"],
  [/^Network request failed/, "network request failed"],
  [/^JSON Parse error|^Unexpected (?:token|end of JSON)/, "invalid JSON"],
];
const WITHHELD = "message withheld";

const cut = (text: string, length: number) => {
  const characters = Array.from(text);
  return characters.length > length ? `${characters.slice(0, length).join("")}…` : text;
};

function summarizeError({ name, message }: CapturedError): string {
  const kind = KINDS.includes(name) ? name : "Error";
  return `${kind}: ${SUMMARIES.find(([pattern]) => pattern.test(message))?.[1] ?? WITHHELD}`;
}

export function redactAppState(facts: AppStateFacts): RedactedAppState {
  return {
    appVersion: facts.appVersion,
    build: facts.build,
    schemaVersion: facts.schemaVersion,
    route: redactRoute(facts.route),
    rowCounts: facts.rowCounts && { ...facts.rowCounts },
    sessionInProgress: facts.sessionInProgress,
    platform: facts.platform,
    osVersion: facts.osVersion,
    errors: facts.errors.slice(0, MAX_ERRORS).map(summarizeError),
  };
}

/** The state as text, keeping only the `keep` newest errors. */
export function formatAppState(state: RedactedAppState, keep = state.errors.length): string {
  const trimmed = state.errors.length - keep;
  return [
    `App version: ${state.appVersion} (build ${state.build})`,
    `Schema migration: ${state.schemaVersion ?? "unknown"}`,
    `Platform: ${state.platform}, OS version ${state.osVersion}`,
    `Route: ${state.route}`,
    `Session in progress: ${state.sessionInProgress === null ? "unknown" : state.sessionInProgress ? "yes" : "no"}`,
    state.rowCounts ? "Rows per table:" : "Rows per table: unknown",
    ...Object.entries(state.rowCounts ?? {}).map(([table, rows]) => `- ${table}: ${rows}`),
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

/**
 * As a browser serializes a query, so that the length measured is the length opened: `encodeURIComponent` leaves `'`
 * as it is, and a browser does not.
 */
const encodeQueryValue = (value: string) => encodeURIComponent(value).replace(/'/g, "%27");

/** Half of a surrogate pair cannot be encoded into a link. */
const wellFormed = (text: string) => text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�");

function compose(report: BugReport, keepErrors: number, shortened: boolean): Issue {
  const description = report.description.trim();
  const expected = report.expected.trim();
  const title = cut((description.split("\n")[0] ?? "").trim(), MAX_TITLE_LENGTH);
  const body = [
    `## Description\n\n${description}`,
    ...(expected ? [`## Expected\n\n${expected}`] : []),
    ...(shortened ? [`_Text shortened ${LIMIT_REASON}_`] : []),
    ...(report.screenshot ? ["## Screenshot\n\nAttach here the screenshot saved on the phone."] : []),
    ...(report.appState ? [`## App state\n\n\`\`\`text\n${formatAppState(report.appState, keepErrors)}\n\`\`\``] : []),
    BUG_REPORT_MARKER,
  ].join("\n\n");
  const query = Object.entries({ title, body }).map(([key, value]) => `${key}=${encodeQueryValue(value)}`);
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
