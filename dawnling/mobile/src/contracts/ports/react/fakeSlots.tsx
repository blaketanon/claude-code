// Stand-ins for the pet renderer in component tests: plain Views that expose what a test wants to assert
// (the accessible label, the mood, the structures) without drawing anything. Used by renderWithPorts.
import { Pressable, Text, View } from 'react-native';
import type { ReactElement } from 'react';

import { TEST_IDS } from '../../testIds';
import type { PetRendererProps, PodProps } from '../pet';
import type { HavenSlotProps, UiSlots } from './slots';

function FakePetRenderer({ view, size = 200, onPress, testID = TEST_IDS.pet.canvas }: PetRendererProps): ReactElement {
  return (
    <Pressable
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={view.a11yLabel}
      onPress={onPress}
      style={{ width: size, height: size }}
    >
      <Text testID={`${testID}-data`}>{`${view.species}|${view.stage}|${view.mood}|${view.marks}|${view.reducedMotion ? 'static' : 'moving'}`}</Text>
    </Pressable>
  );
}

function FakeHavenScene({ view, children, testID = TEST_IDS.pet.haven }: HavenSlotProps): ReactElement {
  return (
    <View testID={testID}>
      <Text testID={`${testID}-data`}>{view.structures.join(',')}</Text>
      {children}
    </View>
  );
}

function FakePod({ species, warmth, testID = TEST_IDS.pet.pod }: PodProps): ReactElement {
  return (
    <View testID={testID}>
      <Text testID={`${testID}-data`}>{`${species ?? 'none'}|${warmth.toFixed(2)}`}</Text>
    </View>
  );
}

export const FakeSlots: UiSlots = { PetRenderer: FakePetRenderer, HavenScene: FakeHavenScene, Pod: FakePod };
