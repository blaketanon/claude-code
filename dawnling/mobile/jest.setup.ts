// Runs after the test environment is installed, for the `ui` Jest project only (see jest.config.js).
import { setUpTests } from 'react-native-reanimated';

// Registers Reanimated's Jest matchers (toHaveAnimatedStyle, ...).
setUpTests();

// AsyncStorage has no native module under Jest and throws as soon as it is imported. This is the package's
// own in-memory mock; its storage starts empty in every test file. A test file that needs something else
// (a quota error, say) overrides it with its own jest.mock call.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
