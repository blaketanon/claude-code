// Safe-area insets that never throw. expo-router mounts a SafeAreaProvider for the whole app, but a screen
// rendered alone in a component test has none, and `useSafeAreaInsets()` throws there. Reading the context
// directly gives the same numbers in the app and zeros in such a test.
import { useContext } from 'react';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import type { EdgeInsets } from 'react-native-safe-area-context';

const NO_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

export function useInsets(): EdgeInsets {
  return useContext(SafeAreaInsetsContext) ?? NO_INSETS;
}
