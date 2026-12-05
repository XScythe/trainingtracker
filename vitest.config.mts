import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    testTimeout: 30000,
    coverage: {
      provider: "v8",
      include: ["src/domain/**/*.ts", "src/data/**/*.ts"],
      exclude: ["**/*.test.ts"],
      reporter: ["text-summary", "text"],
      thresholds: {
        "src/domain/**": { lines: 90, branches: 90 },
        "src/data/**": { lines: 80, branches: 80 },
      },
    },
  },
});
