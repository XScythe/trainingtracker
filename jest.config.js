const os = require("node:os");
const path = require("node:path");
const preset = require("jest-expo/jest-preset");

const BABEL = "\\.[jt]sx?$";
const [babelJestPath, babelOptions] = preset.transform[BABEL];

module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/tests/**/*.test.tsx"],
  collectCoverageFrom: ["app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
  testTimeout: 60000,
  setupFilesAfterEnv: [
    ...(preset.setupFilesAfterEnv ?? []),
    "<rootDir>/tests/support/no-owner-stacks.js",
    "<rootDir>/tests/support/text-input.js",
  ],
  coverageThreshold: { global: { lines: 60 }, "./app/": { lines: 60 } },
  // Measured: 2 workers run as fast as 5 warm and use 15% less CPU cold; parallel agents share this machine.
  maxWorkers: 2,
  // One transform cache for every checkout on the host: jest names its cache folder after `id`, which it otherwise
  // hashes from rootDir, and the transformer keys entries without the checkout's path.
  id: "trainingtracker",
  cacheDirectory: path.join(os.homedir(), ".cache", "trainingtracker-jest"),
  transform: { [BABEL]: [require.resolve("./tests/support/shared-cache-transformer.js"), { babelJestPath, babelOptions }] },
};
