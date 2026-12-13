// Wave-0 navigation spike (spec 6.1 and 14.3, item 3). TEMPORARY routes: spikes/run-spikes.mjs copies this
// directory into src/app/dev/spike-nav/ for the duration of an export and removes it again. It is never
// part of the app.
//
// This layout stands in for the app's root layout: one Stack, with the overlay host as its later sibling.
// The host is plain absolutely-positioned Views (no native modal). It starts below the header row, so the
// header and its Help button are never covered by a sheet or its scrim.
import { Stack } from 'expo-router';
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const HEADER_HEIGHT = 56;

type Overlay = {
  sheet: string | null;
  openSheet: (title: string) => void;
  closeSheet: () => void;
  helpPresses: number;
  pressHelp: () => void;
};

const OverlayContext = createContext<Overlay | null>(null);

export function useOverlay(): Overlay {
  const value = useContext(OverlayContext);
  if (!value) throw new Error('useOverlay: no overlay host above this screen');
  return value;
}

/** A stand-in for ScreenFrame: a header row with the Help button, then the screen. */
export function SpikeFrame({ title, children }: { title: string; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { helpPresses, pressHelp } = useOverlay();
  return (
    <View style={styles.frame}>
      <View testID="frame-header" style={[styles.header, { marginTop: insets.top }]}>
        <Text testID="frame-title" role="heading" style={styles.title}>
          {title}
        </Text>
        <Text testID="help-count" style={styles.count}>
          Help pressed {helpPresses}
        </Text>
        <Pressable testID="help-button" role="button" aria-label="Get help now" onPress={pressHelp} style={styles.help}>
          <Text style={styles.helpText}>Help</Text>
        </Pressable>
      </View>
      <View style={styles.body}>{children}</View>
    </View>
  );
}

export default function SpikeNavLayout() {
  const insets = useSafeAreaInsets();
  const [sheet, setSheet] = useState<string | null>(null);
  const [helpPresses, setHelpPresses] = useState(0);
  const overlay = useMemo<Overlay>(
    () => ({
      sheet,
      openSheet: setSheet,
      closeSheet: () => setSheet(null),
      helpPresses,
      pressHelp: () => setHelpPresses((n) => n + 1),
    }),
    [sheet, helpPresses]
  );

  return (
    <OverlayContext value={overlay}>
      <View style={styles.root}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="flow" options={{ animation: 'slide_from_bottom' }} />
        </Stack>

        {sheet ? (
          <View testID="overlay-host" style={[styles.host, { top: insets.top + HEADER_HEIGHT }]}>
            <Pressable testID="overlay-scrim" aria-label="Close" onPress={() => setSheet(null)} style={styles.scrim} />
            <View testID="overlay-sheet" role="dialog" aria-label={sheet} style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}>
              <Text style={styles.title}>{sheet}</Text>
              <Pressable testID="overlay-close" role="button" onPress={() => setSheet(null)} style={styles.button}>
                <Text style={styles.buttonText}>Close</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </OverlayContext>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  frame: { flex: 1, backgroundColor: '#FBF6EE' },
  header: { height: HEADER_HEIGHT, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
  title: { flex: 1, fontSize: 20, lineHeight: 28, color: '#2A2D3A' },
  count: { fontSize: 15, lineHeight: 21, color: '#5A5F6E' },
  help: { minWidth: 64, height: 48, borderRadius: 999, backgroundColor: '#6B3FA0', alignItems: 'center', justifyContent: 'center' },
  helpText: { fontSize: 17, lineHeight: 24, color: '#FFFFFF' },
  body: { flex: 1, padding: 16, gap: 12 },
  host: { position: 'absolute', left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(30, 34, 51, 0.5)' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, gap: 12 },
  button: { minHeight: 48, borderRadius: 12, backgroundColor: '#1F6F6B', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  buttonText: { fontSize: 17, lineHeight: 24, color: '#FFFFFF' },
});

export const spikeStyles = styles;
