import { Text } from 'react-native';

import { SpikeFrame } from '../_layout';

export default function HomeTab() {
  return (
    <SpikeFrame title="Home">
      <Text testID="tab-body-index">Home tab body</Text>
    </SpikeFrame>
  );
}
