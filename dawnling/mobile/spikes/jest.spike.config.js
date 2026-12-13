// A temporary copy of ../jest.config.js that points both Jest projects at spikes/jest instead of src/.
// It changes nothing else, so a pass here means the real configuration handles the same imports.
//   npx jest --ci --config spikes/jest.spike.config.js
const base = require('../jest.config.js');

/** @type {import('jest').Config} */
module.exports = {
  projects: base.projects.map((project) => ({
    ...project,
    roots: ['<rootDir>/spikes/jest'],
    testMatch: ['<rootDir>/spikes/jest/**/*.spike.test.ts?(x)'],
    // expo-crypto is an Expo package, so its test belongs to the `ui` project only (the pure `domain`
    // project cannot load it, by design).
    testPathIgnorePatterns: ['/node_modules/', ...(project.displayName === 'domain' ? ['expo-crypto\\.spike\\.test'] : [])],
  })),
};
