/** Test support: the one way to run a test with the device in another time zone. */
import { isMainThread } from "node:worker_threads";
import { describe, vi } from "vitest";

/** Runs `run` with the device in `zone`. Only inside `describeInZones`. */
export function inZone<T>(zone: string, run: () => T): T {
  vi.stubEnv("TZ", zone);
  try {
    return run();
  } finally {
    vi.unstubAllEnvs();
  }
}

/**
 * A `describe` for tests that use `inZone`. The weekly mutation testing runs the tests in worker threads, which keep their
 * process's zone whatever TZ says, so it skips these: one that fails there stops the whole run. `check` runs them all.
 */
export function describeInZones(name: string, tests: () => void): void {
  // oxlint-disable-next-line vitest/valid-describe-callback, vitest/valid-title -- both come from the caller
  describe.skipIf(!isMainThread)(name, tests);
}
