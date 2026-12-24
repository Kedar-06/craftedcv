// ESM project: run with --experimental-vm-modules (see the "test" script). No transforms needed.
export default {
  testEnvironment: "node",
  transform: {},
  testMatch: ["**/tests/**/*.test.js"],
  setupFiles: ["<rootDir>/tests/setupEnv.js"],
  clearMocks: true,
  restoreMocks: true,
};
