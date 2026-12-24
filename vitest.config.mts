import { defineConfig } from "vitest/config";

// Only for Stryker (stryker.config.json): its vitest runner measures which tests reach each mutant, which no runner for
// `bun test` does. The unit tests themselves run on `bun test` (bunfig.toml [test]).
export default defineConfig({
  test: {
    include: ["src/domain/**/*.test.ts"],
    testTimeout: 30000,
    // A static mutant reruns every file, and those runs were most of the job. The files share one worker; the only state
    // that outlives a file is plates.ts's cache, keyed by its whole input. They also pass in shuffled order.
    isolate: false,
  },
});
