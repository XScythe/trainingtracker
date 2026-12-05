module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/tests/**/*.test.tsx"],
  collectCoverageFrom: ["app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
  testTimeout: 60000,
  coverageThreshold: { global: { lines: 60 }, "./app/": { lines: 60 } },
  // Measured: 2 workers run as fast as 5 warm and use 15% less CPU cold; parallel agents share this machine.
  maxWorkers: 2,
};
