import { Text } from 'react-native';

import { SpikeFrame } from '../_layout';

export default function JourneyTab() {
  return (
    <SpikeFrame title="Journey">
      <Text testID="tab-body-journey">Journey tab body</Text>
    </SpikeFrame>
  );
}
