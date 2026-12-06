import { describe, expect, test } from "bun:test";
import { type ImplementRun, backoffUntil } from "./ready-tickets";

const TICKET = "https://github.com/o/r/issues/69";
const OTHER = "https://github.com/o/r/issues/70";

let clock = Date.parse("2026-12-05T22:00:00Z");
/** One implement run, started ten minutes after the previous one and ended a minute later. */
const run = (status: string, detail: string | null, url = TICKET, workflow = "tt-implement"): ImplementRun => {
  clock += 10 * 60 * 1000;
  return {
    workflow,
    status,
    detail,
    subject: { url },
    startedAt: new Date(clock).toISOString(),
    endedAt: status === "running" || status === "waiting" ? null : new Date(clock + 60 * 1000).toISOString(),
  };
};
const failed = (url = TICKET) => run("stopped", "implementer failed: the agent's turn was cut short: failed", url);
const minutesAfterEnd = (r: ImplementRun, until: Date | null) =>
  until === null ? null : (until.getTime() - Date.parse(r.endedAt!)) / 60000;

describe("backoffUntil", () => {
  test("a ticket never tried, or whose last run opened a PR, starts now", () => {
    expect(backoffUntil(TICKET, [])).toBeNull();
    expect(backoffUntil(TICKET, [failed(), failed(), run("completed", null)])).toBeNull();
  });

  test("each failure in a row doubles the wait after the last one, from one tick up to 4 hours", () => {
    const runs: ImplementRun[] = [];
    const waits: (number | null)[] = [];
    for (let i = 0; i < 7; i++) {
      runs.push(failed());
      waits.push(minutesAfterEnd(runs.at(-1)!, backoffUntil(TICKET, runs)));
    }
    expect(waits).toEqual([10, 20, 40, 80, 160, 240, 240]);
  });

  test("an escalation ends the streak: only failures count", () => {
    const runs = [failed(), failed(), run("stopped", "escalated to a human"), failed()];
    expect(minutesAfterEnd(runs.at(-1)!, backoffUntil(TICKET, runs))).toBe(10);
  });

  test("runs of other tickets and other workflows do not count", () => {
    const runs = [failed(), failed(OTHER), run("stopped", "implementer failed: x", TICKET, "tt-review"), failed(OTHER)];
    expect(minutesAfterEnd(runs[0], backoffUntil(TICKET, runs))).toBe(10);
  });

  test("T3 lists runs newest first; the order given does not matter", () => {
    const runs = [failed(), failed(), failed()];
    expect(backoffUntil(TICKET, runs.toReversed())).toEqual(backoffUntil(TICKET, runs));
    expect(minutesAfterEnd(runs[2], backoffUntil(TICKET, runs))).toBe(40);
  });

  test("a run still in flight starts no back-off", () => {
    expect(backoffUntil(TICKET, [failed(), failed(), run("waiting", "agent implement")])).toBeNull();
  });
});
