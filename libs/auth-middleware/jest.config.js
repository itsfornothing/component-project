module.exports = {
  testEnvironment: 'node',
  testTimeout: 60000,
  coverageDirectory: 'coverage',
  collectCoverageFrom: ['src/**/*.js', 'test-utils/**/*.js'],
  coverageThreshold: {
    global: {
      lines: 70,
    },
  },
  testMatch: ['**/__tests__/**/*.test.js'],
};
