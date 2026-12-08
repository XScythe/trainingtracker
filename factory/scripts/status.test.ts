import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deployRecord, liveState, verdict } from "./status";
import { factoryDir } from "./lib";

const ROOT = "/root/factory/workflows/trainingtracker-factory.ts";
const tags = ["tt-review@8", "tt-review@9"];
const link = { target: ROOT, changedMs: 1000 };

describe("liveState", () => {
  test("T3's report after the link changed, with every version of main's file, matches main", () => {
    expect(liveState({ link, rootFile: ROOT, registered: { atMs: 2000, workflows: [...tags, "other@1"] }, expected: tags })).toStartWith(
      "matches main",
    );
  });
  test("a version main defines that T3 did not register differs", () => {
    expect(liveState({ link, rootFile: ROOT, registered: { atMs: 2000, workflows: ["tt-review@8"] }, expected: tags })).toBe(
      "differs from main (reported 1970-01-01T00:00:02.000Z): missing tt-review@9",
    );
  });
  test("a report older than the link (a manual relink since) is unknown, not current", () => {
    expect(
      liveState({ link: { target: ROOT, changedMs: 5000 }, rootFile: ROOT, registered: { atMs: 2000, workflows: tags }, expected: tags }),
    ).toStartWith("unknown");
  });
  test("no report in the rotated trace log is unknown", () => {
    expect(liveState({ link, rootFile: ROOT, registered: null, expected: tags })).toStartWith("unknown");
  });
  test("no link, or a link to another file, is said so", () => {
    expect(liveState({ link: null, rootFile: ROOT, registered: null, expected: tags })).toStartWith("not deployed");
    expect(liveState({ link: { target: "/wt/x.ts", changedMs: 0 }, rootFile: ROOT, registered: null, expected: tags })).toStartWith(
      "wrong link",
    );
  });
  test("main's file that cannot be read is unknown", () => {
    expect(liveState({ link, rootFile: ROOT, registered: { atMs: 2000, workflows: tags }, expected: { error: "git failed" } })).toStartWith(
      "unknown",
    );
  });
});

describe("deployRecord", () => {
  const blobs = { checkout: "aaa", main: "bbb" };
  test("is a dated record, whatever it says", () => {
    expect(deployRecord({ blob: "bbb", at: "t" }, blobs)).toBe("deployed main's file at t");
    expect(deployRecord({ blob: "aaa", at: "t" }, blobs)).toContain("main has moved on");
    expect(deployRecord({ blob: "ccc", at: "t" }, blobs)).toContain("neither");
    expect(deployRecord(null, blobs)).toStartWith("none");
  });
  test("is unknown when main's file could not be read or the stamp is unreadable", () => {
    expect(deployRecord({ blob: "bbb", at: "t" }, { checkout: null, main: null })).toStartWith("unknown");
    expect(deployRecord({ error: "bad json" }, blobs)).toStartWith("unknown");
  });
});

describe("verdict", () => {
  const checkout = { branch: "main", clean: true, behindMain: 0 };
  const live = "matches main: ...";
  test("ok only when live state matches and nothing is unknown", () => {
    expect(verdict({ live, checkout, runs: [] })).toBe("ok");
  });
  test("a stale stamp cannot make it ok: the live state decides", () => {
    expect(verdict({ live: "unknown: the link changed at …", checkout, runs: [] })).toStartWith("unknown");
  });
  test("a failed command anywhere makes it unknown", () => {
    expect(verdict({ live, checkout, runs: "unknown: t3 workflow list failed" })).toStartWith("unknown");
    expect(verdict({ live, checkout: { ...checkout, behindMain: "unknown: git fetch failed" }, runs: [] })).toStartWith("unknown");
    expect(verdict({ live, checkout, runs: [{ model: "unknown: t3 thread show failed" }] })).toStartWith("unknown");
  });
  test("a root checkout off main is attention", () => {
    expect(verdict({ live, checkout: { ...checkout, clean: false }, runs: [] })).toStartWith("attention");
  });
});

describe("status.ts at the CLI boundary", () => {
  const scratch = mkdtempSync(join(tmpdir(), "tt-status-"));
  // `--root` defaults to a path that does not exist, as on CI: the host's own root checkout never leaks into a case.
  const run = (bin: Record<string, string>, setupHome?: (home: string) => void, root?: (dir: string) => string) => {
    const dir = mkdtempSync(join(scratch, "case-"));
    const [binDir, home] = [join(dir, "bin"), join(dir, "home")];
    mkdirSync(binDir);
    mkdirSync(join(home, ".t3", "workflows"), { recursive: true });
    for (const [name, script] of Object.entries(bin)) {
      writeFileSync(join(binDir, name), `#!/bin/sh\n${script}\n`);
      chmodSync(join(binDir, name), 0o755);
    }
    setupHome?.(home);
    const rootDir = root ? root(dir) : join(dir, "no-such-root");
    const result = Bun.spawnSync([process.execPath, join(factoryDir, "scripts", "status.ts"), "--root", rootDir], {
      env: { ...process.env, HOME: home, PATH: `${binDir}:${process.env.PATH}` },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.stderr.toString()).toBe("");
    return JSON.parse(result.stdout.toString());
  };

  test("failing git and t3 report unknown, never an all-clear with no runs", () => {
    const out = run({ git: 'echo "git: boom" >&2; exit 1', t3: 'echo "t3: server down" >&2; exit 1' });
    expect(out.verdict).toStartWith("unknown");
    expect(out.runs).toBe("unknown: t3 workflow list failed: t3: server down");
    expect(out.checkout.branch).toStartWith("unknown");
    expect(out.checkout.clean).toStartWith("unknown");
    expect(out.checkout.behindMain).toStartWith("unknown");
    expect(out.live).toStartWith("not deployed");
  });

  test("a failed detail or thread lookup marks that run's model unknown, not absent", () => {
    const t3 = [
      'case "$2" in',
      // Open runs are listed one status at a time (`--status <s>`), running first.
      `  list) case "$4" in waiting) echo '[{"runId":"r1","workflow":"tt-review","version":9,"title":"a","status":"waiting"}]';; running) echo '[{"runId":"r2","workflow":"tt-review","version":9,"title":"b","status":"running"}]';; *) echo '[]';; esac;;`,
      `  show) if [ "$1" = thread ]; then echo "no thread" >&2; exit 1; fi; if [ "$3" = r1 ]; then echo "gone" >&2; exit 1; fi; echo '{"steps":[{"kind":"agent","status":"running","threadId":"t1"}]}';;`,
      "esac",
    ].join("\n");
    const out = run({ git: "exit 1", t3 });
    expect(out.runs.map((r: { model: string }) => r.model)).toEqual([
      "unknown: t3 thread show failed: no thread",
      "unknown: t3 workflow show failed: gone",
    ]);
    expect(out.verdict).toStartWith("unknown");
  });

  test("a stale stamp beside a link changed after it is reported as a record, with live state unknown", () => {
    const out = run({ git: "exit 1", t3: "echo '[]'" }, (home) => {
      writeFileSync(join(home, ".t3", "tt-deployed.json"), JSON.stringify({ blob: "bbb", at: "2026-01-01T00:00:00Z" }));
      symlinkSync("/elsewhere/trainingtracker-factory.ts", join(home, ".t3", "workflows", "trainingtracker-factory.ts"));
    });
    expect(out.lastVerifiedDeploy).toStartWith("unknown: deployed 2026-01-01T00:00:00Z");
    expect(out.live).toStartWith("wrong link");
    expect(out.verdict).not.toBe("ok");
  });

  // A root checkout that cannot be entered (missing, a file, not a repository) is unknown, never a crash.
  const unreadableRoots: [string, (dir: string) => string][] = [
    ["missing", (dir) => join(dir, "missing")],
    [
      "a plain file",
      (dir) => {
        writeFileSync(join(dir, "file"), "x\n");
        return join(dir, "file");
      },
    ],
    [
      "an empty directory, not a repository",
      (dir) => {
        mkdirSync(join(dir, "empty"));
        return join(dir, "empty");
      },
    ],
    ["a missing directory under a missing parent", (dir) => join(dir, "a", "b", "c")],
  ];
  for (const [name, root] of unreadableRoots)
    test(`a root checkout that is ${name} reports unknown with real git`, () => {
      const out = run({ t3: "echo '[]'" }, undefined, root);
      expect(out.runs).toEqual([]);
      expect(out.checkout.branch).toStartWith("unknown");
      expect(out.checkout.clean).toStartWith("unknown");
      expect(out.checkout.behindMain).toStartWith("unknown");
      expect(out.lastVerifiedDeploy).toStartWith("none:");
      expect(out.verdict).toStartWith("unknown");
    });

  test("cleanup", () => rmSync(scratch, { recursive: true, force: true }));
});

describe("host and threads in the verdict", () => {
  const ok = { live: "matches main (reported x)", checkout: { branch: "main", clean: true, behindMain: 0 }, runs: [] };
  const calm = { load1: 3, cores: 6, memAvailableMb: 5000, swapFreeMb: 100, overloaded: null };
  test("a calm host, owned threads and implementers within the cap are ok", () => {
    expect(verdict({ ...ok, host: calm, threads: [{ run: "tt-review@10 x" }], implementers: { live: 2, cap: 2 } })).toBe("ok");
  });
  test("an overloaded host, an orphan or implementers over the cap need attention", () => {
    expect(verdict({ ...ok, host: { ...calm, overloaded: "load 20 on 6 cores" } })).toBe("attention: host overloaded (load 20 on 6 cores)");
    expect(verdict({ ...ok, threads: [{ run: "orphan: its run has ended" }] })).toBe(
      "attention: 1 orphaned factory thread(s) still running",
    );
    expect(verdict({ ...ok, implementers: { live: 3, cap: 2 } })).toBe("attention: 3 implementer threads live, cap 2");
  });
});
