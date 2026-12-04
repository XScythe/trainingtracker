module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/tests/**/*.test.tsx"],
  collectCoverageFrom: ["app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
  testTimeout: 60000,
  coverageThreshold: { global: { lines: 60 }, "./app/": { lines: 60 } },
};
