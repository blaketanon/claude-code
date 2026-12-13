import { Text } from 'react-native';

import { SpikeFrame } from '../_layout';

export default function TalkTab() {
  return (
    <SpikeFrame title="Talk">
      <Text testID="tab-body-talk">Talk tab body</Text>
    </SpikeFrame>
  );
}
