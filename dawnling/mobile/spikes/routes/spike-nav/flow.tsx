// A flow screen pushed over the tabs with animation 'slide_from_bottom' (see ./_layout.tsx).
import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { SpikeFrame, spikeStyles, useOverlay } from './_layout';

export default function Flow() {
  const { openSheet, sheet } = useOverlay();
  return (
    <SpikeFrame title="Flow screen">
      <Text testID="flow-body">Pushed over the tabs</Text>
      <Text testID="sheet-state">{sheet ? `Sheet open: ${sheet}` : 'No sheet'}</Text>
      <Pressable testID="open-sheet" role="button" onPress={() => openSheet('Report a reply')} style={spikeStyles.button}>
        <Text style={spikeStyles.buttonText}>Open sheet</Text>
      </Pressable>
      <Pressable testID="flow-back" role="button" onPress={() => router.back()} style={spikeStyles.button}>
        <Text style={spikeStyles.buttonText}>Back</Text>
      </Pressable>
    </SpikeFrame>
  );
}
