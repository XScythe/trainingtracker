// Fetches the screenshots Maestro took of a PR in CI, says which flows passed, and writes them as one page to look at.
// Usage: bun run shots <pr> [<name>...]    names as in the flows' `takeScreenshot`; none for every one
// The page is one HTML file with absolute image paths. CI keeps the artifacts 3 days (.github/workflows/maestro.yml).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export type Shot = { name: string; flow: string; file: string };

const filesIn = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();

/** The screenshots the flows asked for, not those Maestro adds itself on a failure: `<flow>/takeScreenshot/<name>.png`. */
export function shotsIn(dir: string): Shot[] {
  return filesIn(dir).flatMap((file) => {
    const [flow = "", step, base = ""] = file.split(path.sep).slice(-3);
    return step === "takeScreenshot" && base.endsWith(".png") ? [{ name: base.slice(0, -".png".length), flow, file }] : [];
  });
}

/** The lines Maestro ends each flow with, e.g. "[Failed] home (16s) (Element not found)", failed ones first. */
export function flowResults(dir: string): string[] {
  const logs = filesIn(dir).filter((file) => path.basename(file) === "maestro.log" && path.basename(path.dirname(file)) !== "logs");
  const lines = logs.flatMap((log) => readFileSync(log, "utf8").match(/^\[(?:Passed|Failed)\] .+$/gm) ?? []);
  return [...new Set(lines)].sort();
}

/** The shots with these names, in that order, or all; the first flow's where several take the same, as every one does of the first run. */
export function chosen(shots: Shot[], names: string[]): { shots: Shot[]; missing: string[] } {
  const first = new Map<string, Shot>();
  for (const shot of shots) if (!first.has(shot.name)) first.set(shot.name, shot);
  if (names.length === 0) return { shots: [...first.values()].sort((a, b) => a.name.localeCompare(b.name)), missing: [] };
  return {
    shots: names.flatMap((name) => first.get(name) ?? []),
    missing: names.filter((name) => !first.has(name)),
  };
}

export const sheet = (shots: Shot[]): string => `<!doctype html>
<meta charset="utf-8">
<style>
  div { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px 12px }
  figure { margin: 0 }
  img { width: 100%; display: block; border-radius: 12px }
  figcaption { font: 13px sans-serif; padding-top: 6px }
</style>
<div>
${shots.map(({ name, file }) => `<figure><img src="${Bun.escapeHTML(file)}"><figcaption>${Bun.escapeHTML(name)}</figcaption></figure>`).join("\n")}
</div>
`;

const fail = (message: string): never => {
  console.error(`shots: ${message}`);
  process.exit(1);
};

const gh = (...args: string[]): string => {
  const r = spawnSync("gh", args, { encoding: "utf8" });
  if (r.status !== 0) fail(`gh ${args.slice(0, 2).join(" ")}: ${(r.stderr || r.error?.message || "failed").trim()}`);
  return r.stdout;
};

function main([pr, ...names]: string[]) {
  if (!pr || !/^\d+$/.test(pr)) return fail("usage: bun run shots <pr> [<name>...]");
  const { headRefOid } = JSON.parse(gh("pr", "view", pr, "--json", "headRefOid")) as { headRefOid: string };
  type Run = { databaseId: number; status: string; conclusion: string };
  const runs = JSON.parse(
    gh("run", "list", "--workflow", "maestro.yml", "--commit", headRefOid, "--limit", "1", "--json", "databaseId,status,conclusion"),
  ) as Run[];
  const [run] = runs;
  if (!run) return fail(`no Maestro run of #${pr} at ${headRefOid.slice(0, 8)}: it is a draft, or changes nothing the APK holds`);
  // A run still going has only some shards' artifacts, and they would be taken for all of them.
  if (run.status !== "completed") return fail(`Maestro run ${run.databaseId} of #${pr} is ${run.status}: ask again once it is done`);

  const dir = path.join(tmpdir(), `tt-shots-${run.databaseId}`);
  if (!existsSync(dir)) {
    // Moved into place once complete, so that a download cut short is not taken for one that is done.
    const partial = `${dir}-${process.pid}`;
    mkdirSync(partial, { recursive: true });
    process.on("exit", () => rmSync(partial, { recursive: true, force: true }));
    gh("run", "download", String(run.databaseId), "--pattern", "maestro-screenshots-*", "--dir", partial);
    renameSync(partial, dir);
  }

  const all = shotsIn(dir);
  const { shots, missing } = chosen(all, names);
  console.log([`#${pr} at ${headRefOid.slice(0, 8)}, run ${run.databaseId}: ${run.conclusion}`, ...flowResults(dir)].join("\n"));
  if (names.length === 0) console.log(`Screenshots: ${shots.map(({ name }) => name).join(" ")}`);
  if (missing.length > 0)
    return fail(
      `no screenshot named ${missing.join(", ")}. There are: ${chosen(all, [])
        .shots.map(({ name }) => name)
        .join(" ")}`,
    );
  const page = path.join(dir, "sheet.html");
  writeFileSync(page, sheet(shots));
  console.log(`Page: ${page}`);
}

if (import.meta.main) main(process.argv.slice(2));
