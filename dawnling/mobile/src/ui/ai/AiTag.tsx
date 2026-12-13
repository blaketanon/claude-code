// The "AI" tag and the report control (spec 10.9, R-NOTE-5). Every AI-written line outside Talk carries the
// small text tag "AI" (spoken: "Written by AI") with the report control next to it; Talk has its persistent
// label instead and puts `ReportControl` on each AI reply. The control opens the report sheet through the
// UI bus; nothing is sent until the user chooses a reason and taps Send.
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { usePorts } from '@/contracts/ports/react';
import { TEST_IDS } from '@/contracts/testIds';
import type { ReportTarget } from '@/contracts/uiBus';

import { Button } from '../primitives/Button';
import { Tag } from '../primitives/choices';
import { useTheme } from '../theme/ThemeProvider';

export interface ReportControlProps {
  /** The one line the report would send (10.9). */
  target: ReportTarget;
  testID?: string;
}

/** Opens the report sheet for one AI-written line. A 48 dp target with a word, not just a flag. */
export function ReportControl({ target, testID = TEST_IDS.ai.reportControl }: ReportControlProps): ReactElement {
  const { ui, copy } = usePorts();
  return <Button testID={testID} variant="quiet" icon="flag" label={copy.ai.reportControl} onPress={() => ui.openReport(target)} />;
}

export interface AiTagProps {
  /**
   * The line the tag sits beside. With a target the report control is drawn next to the tag, which is what
   * 10.9 requires wherever an AI line is shown; leave it out only where the control is drawn separately.
   */
  target?: ReportTarget;
}

export function AiTag({ target }: AiTagProps): ReactElement {
  const { copy } = usePorts();
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
      <View style={{ justifyContent: 'center' }}>
        <Tag testID={TEST_IDS.ai.tag} label={copy.ai.tag} accessibilityLabel={copy.ai.tagA11y} />
      </View>
      {target ? <ReportControl target={target} /> : null}
    </View>
  );
}
