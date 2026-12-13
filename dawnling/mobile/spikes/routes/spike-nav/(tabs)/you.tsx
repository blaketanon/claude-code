import { Text } from 'react-native';

import { SpikeFrame } from '../_layout';

export default function YouTab() {
  return (
    <SpikeFrame title="You">
      <Text testID="tab-body-you">You tab body</Text>
    </SpikeFrame>
  );
}
