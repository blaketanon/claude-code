// "Not saved. [Keep this message]" (spec 10.6 item 8). A message that set off a self-harm or violence card is
// not written anywhere unless the user asks: it stays on screen with this chip under it, and only a tap on
// [Keep this message] saves it. Talk, the check-in note, reasons and plans all draw the same chip.
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { usePorts } from '@/contracts/ports/react';
import { TEST_IDS } from '@/contracts/testIds';

import { Button } from '../primitives/Button';
import { Tag } from '../primitives/choices';
import { useTheme } from '../theme/ThemeProvider';

export interface NotSavedChipProps {
  /** The one thing that saves the message. The screen then stops drawing the chip. */
  onKeep: () => void;
  /** Default `TEST_IDS.safety.notSavedChip`; the button is always `TEST_IDS.safety.keepMessage`. */
  testID?: string;
}

export function NotSavedChip({ onKeep, testID = TEST_IDS.safety.notSavedChip }: NotSavedChipProps): ReactElement {
  const { copy } = usePorts();
  const theme = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.spacing.sm }}>
      <View style={{ justifyContent: 'center', maxWidth: '100%' }}>
        <Tag label={copy.safetyCard.notSaved} />
      </View>
      {/* It saves the message where the user is; it leads nowhere, so it is a button, not a link. */}
      <Button testID={TEST_IDS.safety.keepMessage} variant="quiet" label={copy.safetyCard.keepMessage} onPress={onKeep} />
    </View>
  );
}
