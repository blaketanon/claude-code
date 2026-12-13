// Buttons (spec 12.8): every target is at least 48 x 48 dp and grows with the text. Red (`emergency`) is for
// emergency call buttons only; a destructive action is never styled red.
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { MIN_TARGET } from '@/contracts/theme/tokens';

import { useTheme } from '../theme/ThemeProvider';
import type { KitTheme } from '../theme/kitTheme';
import { chosenProps } from './a11y';
import { AppText } from './AppText';
import type { TextTone } from './AppText';
import { Icon } from './Icon';
import type { IconName } from './Icon';

/**
 * primary     the one main action of a screen
 * secondary   an outlined alternative of equal weight
 * quiet       an underlined text button ("I'm drinking right now"); see `role` for when it is a link
 * emergency   a call button to the emergency number: the only red thing in the app
 * sos         "I need a moment"
 */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'emergency' | 'sos';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  /** Draws a tick before the label and reports the choice to screen readers (a choice that has been made). */
  selected?: boolean;
  /**
   * What a screen reader calls it. Default 'button', whatever the variant looks like. Pass 'link' ONLY where
   * the press takes the user to another screen or page; a quiet button that does something here (clears a
   * flag, opens a sheet) is a button.
   */
  role?: 'button' | 'link';
  icon?: IconName;
  /** Stretch to the container's width. Default: true, except for `quiet`. */
  fullWidth?: boolean;
  testID?: string;
  /** Only when the spoken label must differ from the visible one. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

interface Paint { background: string; border: string | null; tone: TextTone }

function paintOf(variant: ButtonVariant, theme: KitTheme): Paint {
  const { colors } = theme;
  switch (variant) {
    case 'primary':
      return { background: colors.action, border: null, tone: 'onAction' };
    case 'emergency':
      return { background: colors.emergency, border: null, tone: 'onEmergency' };
    case 'sos':
      return { background: colors.sos, border: null, tone: 'onSos' };
    case 'secondary':
      return { background: 'transparent', border: colors.action, tone: 'action' };
    case 'quiet':
      return { background: 'transparent', border: null, tone: 'action' };
  }
}

export function Button({
  label, onPress, variant = 'primary', disabled = false, selected, role = 'button', icon, fullWidth, testID, accessibilityLabel, accessibilityHint, style,
}: ButtonProps): ReactElement {
  const theme = useTheme();
  const paint = paintOf(variant, theme);
  const stretch = fullWidth ?? variant !== 'quiet';
  const glyph: IconName | undefined = selected ? 'check' : icon;
  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      aria-disabled={disabled}
      {...chosenProps(selected, role)}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: MIN_TARGET,
          minWidth: MIN_TARGET,
          alignSelf: stretch ? 'stretch' : 'flex-start',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: theme.spacing.sm,
          paddingHorizontal: variant === 'quiet' ? theme.spacing.sm : theme.spacing.lg,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.radii.lg,
          backgroundColor: paint.background,
          borderWidth: paint.border === null ? 0 : 2,
          borderColor: paint.border ?? 'transparent',
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {glyph ? <Icon name={glyph} color={theme.colors[paint.tone]} /> : null}
      <View style={{ flexShrink: 1 }}>
        <AppText variant="body" weight="medium" tone={paint.tone} align="center" underline={variant === 'quiet'}>
          {label}
        </AppText>
      </View>
    </Pressable>
  );
}

export interface IconButtonProps {
  icon: IconName;
  /** There is no visible word, so the label is required. */
  accessibilityLabel: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
  /** Outline the button (stepper keys). Default: plain. */
  outlined?: boolean;
}

/** A 48 dp square button that shows only a glyph (back, close, the stepper keys). */
export function IconButton({ icon, accessibilityLabel, onPress, disabled = false, testID, outlined = false }: IconButtonProps): ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: MIN_TARGET,
        height: MIN_TARGET,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: theme.radii.pill,
        borderWidth: outlined ? 2 : 0,
        borderColor: theme.colors.action,
        opacity: disabled ? 0.45 : pressed ? 0.6 : 1,
      })}
    >
      <Icon name={icon} size={24} color={outlined ? theme.colors.action : theme.colors.text} />
    </Pressable>
  );
}
