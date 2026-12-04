module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/tests/**/*.test.tsx"],
  collectCoverageFrom: ["app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
  coverageThreshold: { global: { lines: 60 } },
};
