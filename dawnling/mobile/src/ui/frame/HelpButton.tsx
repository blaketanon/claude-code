// "Get help now" (spec 6.1): in the header of every screen. testID 'help-button', spoken label "Get help now",
// visible text "Help", a 48 dp target. It opens the Help sheet through the UI bus; the sheet is drawn by the
// overlay host below the header, so this button stays visible and tappable while any sheet is open.
import type { ReactElement } from 'react';
import { Pressable } from 'react-native';

import { usePorts } from '@/contracts/ports/react';
import { TEST_IDS } from '@/contracts/testIds';
import { MIN_TARGET } from '@/contracts/theme/tokens';

import { AppText } from '../primitives/AppText';
import { Icon } from '../primitives/Icon';
import { useTheme } from '../theme/ThemeProvider';

/** Header text is allowed to double (12.8 rule 5) and no more: at 200% a 17 dp word still fits the 56 dp header row. */
export const HEADER_MAX_FONT_SCALE = 2;

export function HelpButton(): ReactElement {
  const { ui, copy } = usePorts();
  const theme = useTheme();
  return (
    <Pressable
      testID={TEST_IDS.helpButton}
      accessibilityRole="button"
      accessibilityLabel={copy.help.buttonA11y}
      onPress={() => ui.openHelp()}
      style={({ pressed }) => ({
        minWidth: MIN_TARGET,
        minHeight: MIN_TARGET,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: theme.spacing.xs,
        paddingHorizontal: theme.spacing.md,
        borderRadius: theme.radii.pill,
        borderWidth: 2,
        borderColor: theme.colors.text,
        backgroundColor: theme.colors.surface,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Icon name="help" color={theme.colors.text} />
      <AppText variant="body" weight="bold" maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}>
        {copy.help.button}
      </AppText>
    </Pressable>
  );
}
