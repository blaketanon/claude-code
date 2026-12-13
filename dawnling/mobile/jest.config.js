// Two Jest projects (spec 12.9). Run both with `CI=1 npx jest --ci`, or one with `--selectProjects domain`.
//
//   domain  Pure TypeScript under src/domain, src/contracts and src/content. Node environment, no React
//           Native setup, so these tests start fast and cannot lean on a device API by accident.
//   ui      Everything else under src/, plus any `*.ui.test.tsx` file wherever it lives (for example a
//           contract test under src/contracts that has to render React). jest-expo preset with Reanimated.
//
// Test files are `*.test.ts` / `*.test.tsx`. Playwright specs (`e2e/*.spec.ts`) are never picked up.
const fs = require('node:fs');

const expoPreset = require('jest-expo/jest-preset');

const PURE_DIRS = ['domain', 'contracts', 'content'];

// The same Babel transform jest-expo uses (babel-preset-expo through jest-expo's own Jest 30 babel-jest),
// so TypeScript means the same thing in both projects.
const SOURCE_PATTERN = '\\.[jt]sx?$';
const expoTransform = expoPreset.transform[SOURCE_PATTERN];
if (!expoTransform) {
  throw new Error(`jest.config.js: jest-expo no longer registers its transform under ${SOURCE_PATTERN}`);
}

// "@/x" -> "src/x", matching tsconfig.json.
const alias = { '^@/(.*)$': '<rootDir>/src/$1' };

// @noble/curves and @noble/hashes 2.x ship ES modules only, so Babel has to transform them for Jest.
const ESM_ONLY_PACKAGES = ['@noble'];
// babel-preset-expo rewrites every `process.env.EXPO_PUBLIC_*` read into an import of `expo/virtual/env`
// (one line of ES module: `export const env = process.env`). src/contracts/env.ts reads the two public build
// variables, so anything that imports the `@/contracts` barrel pulls that module in, in the pure project too.
const DOMAIN_ESM_PATHS = [...ESM_ONLY_PACKAGES, 'expo/virtual'];
const domainTransformIgnore = [`/node_modules/(?!(${DOMAIN_ESM_PATHS.join('|')})/)`];
const uiTransformIgnore = expoPreset.transformIgnorePatterns.map((pattern) =>
  pattern.startsWith('/node_modules/(?!(') ? pattern.replace('/node_modules/(?!(', `/node_modules/(?!(${ESM_ONLY_PACKAGES.join('|')}|`) : pattern
);

// Jest refuses a root that does not exist, and the pure directories are created by different modules.
const existingPureRoots = PURE_DIRS.map((dir) => `<rootDir>/src/${dir}`).filter((root) =>
  fs.existsSync(root.replace('<rootDir>', __dirname))
);

/** @type {import('jest').Config} */
module.exports = {
  projects: [
    {
      displayName: 'domain',
      rootDir: __dirname,
      roots: existingPureRoots.length > 0 ? existingPureRoots : ['<rootDir>/src'],
      testEnvironment: 'node',
      testMatch: [`<rootDir>/src/{${PURE_DIRS.join(',')}}/**/*.test.ts?(x)`],
      testPathIgnorePatterns: ['/node_modules/', '\\.ui\\.test\\.tsx$'],
      transform: { [SOURCE_PATTERN]: expoTransform },
      transformIgnorePatterns: domainTransformIgnore,
      moduleNameMapper: alias,
      moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
    },
    {
      displayName: 'ui',
      rootDir: __dirname,
      roots: ['<rootDir>/src'],
      preset: 'jest-expo',
      resolver: 'react-native-reanimated/jest/resolver',
      setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
      testMatch: ['<rootDir>/src/**/*.test.ts?(x)'],
      testPathIgnorePatterns: [
        '/node_modules/',
        // The pure directories belong to the domain project, except files that opt in with `.ui.test.tsx`.
        `<rootDir>/src/(${PURE_DIRS.join('|')})/(?!.*\\.ui\\.test\\.tsx$)`,
      ],
      transformIgnorePatterns: uiTransformIgnore,
      moduleNameMapper: alias,
    },
  ],
};
