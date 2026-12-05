module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/tests/**/*.test.tsx"],
  // Measured: 2 workers run as fast as 5 warm and use 15% less CPU cold; parallel agents share this machine.
  maxWorkers: 2,
};
