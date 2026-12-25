import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chosen, flowResults, sheet, shotsIn } from "../../scripts/shots";

const dir = mkdtempSync(path.join(tmpdir(), "tt-shots-test-"));
const put = (file: string, text = "") => {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
};
/** What a shard's artifact holds: the paths as `gh run download` leaves them. */
const shard = (n: number, flow: string) => `maestro-screenshots-${n}/work/app/maestro-out/2026-12-25_144410/${flow}`;

beforeAll(() => {
  put(`${shard(1, "home")}/takeScreenshot/train.png`);
  put(`${shard(1, "home")}/takeScreenshot/first-run.png`);
  put(`${shard(1, "home")}/logs/maestro.log`, "[Failed] not a result line of the run\n");
  put(`${shard(2, "session")}/takeScreenshot/session-plan.png`);
  put(`${shard(2, "session")}/takeScreenshot/first-run.png`);
  put(`${shard(2, "session")}/screenshots/step-009-assertCondition.png`);
  put("maestro-screenshots-1/work/app/maestro.log", "Waiting for flows\n[Passed] home (31s)\n1/1 Flow Passed in 31s\n");
  put("maestro-screenshots-2/work/app/maestro.log", "[Failed] session (4m 16s) (Element not found)\n");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("finds the screenshots the flows asked for, with their flow", () => {
  expect(shotsIn(dir).map(({ flow, name }) => `${flow}/${name}`)).toEqual([
    "home/first-run",
    "home/train",
    "session/first-run",
    "session/session-plan",
  ]);
});

test("reads each flow's result from the shards' logs, the failed ones first", () => {
  expect(flowResults(dir)).toEqual(["[Failed] session (4m 16s) (Element not found)", "[Passed] home (31s)"]);
});

test("chooses by name in the order asked for, says which there are none of, and takes each name once", () => {
  const shots = shotsIn(dir);
  expect(chosen(shots, []).shots.map(({ name }) => name)).toEqual(["first-run", "session-plan", "train"]);
  const { shots: some, missing } = chosen(shots, ["train", "sesion-plan", "first-run"]);
  expect(some.map(({ name, flow }) => `${flow}/${name}`)).toEqual(["home/train", "home/first-run"]);
  expect(missing).toEqual(["sesion-plan"]);
});

test("puts each screenshot on the page by its absolute path, over its name", () => {
  const page = sheet([{ name: "a<b", flow: "home", file: "/tmp/x/a&b.png" }]);
  expect(page).toStartWith("<!doctype html>");
  expect(page).toContain('<img src="/tmp/x/a&amp;b.png"><figcaption>a&lt;b</figcaption>');
});
