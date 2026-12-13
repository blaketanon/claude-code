// Text in the five sizes of the type scale (spec 12.8: 15 / 17 / 20 / 24 / 32, line height 1.4). Text scales
// with the OS setting; nothing here fixes a height, so a paragraph grows instead of clipping (12.8 rule 5).
import type { ReactElement } from 'react';
import { Text } from 'react-native';
import type { StyleProp, TextProps, TextStyle } from 'react-native';

import { lineHeight } from '@/contracts/theme/tokens';
import type { ColorTokens } from '@/contracts/theme/tokens';

import { useTheme } from '../theme/ThemeProvider';

export type TextVariant = 'small' | 'body' | 'title' | 'heading' | 'hero';
/** A token name; the default is `text`. */
export type TextTone = Extract<keyof ColorTokens, 'text' | 'textSecondary' | 'action' | 'onAction' | 'onSos' | 'onEmergency' | 'bg'>;
export type TextWeight = 'regular' | 'medium' | 'bold';

const WEIGHTS: Record<TextWeight, TextStyle['fontWeight']> = { regular: '400', medium: '600', bold: '700' };
const DEFAULT_WEIGHT: Record<TextVariant, TextWeight> = { small: 'regular', body: 'regular', title: 'medium', heading: 'bold', hero: 'bold' };

export interface AppTextProps extends Omit<TextProps, 'style'> {
  variant?: TextVariant;
  tone?: TextTone;
  weight?: TextWeight;
  align?: 'left' | 'center' | 'right';
  /** Marks the text as a heading for screen readers. */
  header?: boolean;
  underline?: boolean;
  style?: StyleProp<TextStyle>;
}

export function AppText({ variant = 'body', tone = 'text', weight, align, header = false, underline = false, style, children, ...rest }: AppTextProps): ReactElement {
  const theme = useTheme();
  const fontSize = theme.typeScale[variant];
  const base: TextStyle = {
    color: theme.colors[tone],
    fontSize,
    lineHeight: lineHeight(fontSize),
    fontWeight: WEIGHTS[weight ?? DEFAULT_WEIGHT[variant]],
    textAlign: align,
    textDecorationLine: underline ? 'underline' : undefined,
  };
  return (
    <Text accessibilityRole={header ? 'header' : undefined} {...rest} style={[base, style]}>
      {children}
    </Text>
  );
}

type Preset = Omit<AppTextProps, 'variant'>;

/** 32: the hero number and the bystander card. */
export function Hero(props: Preset): ReactElement {
  return <AppText variant="hero" {...props} />;
}
/** 24: a screen's heading. A heading for screen readers unless `header={false}`. */
export function Heading({ header = true, ...props }: Preset): ReactElement {
  return <AppText variant="heading" header={header} {...props} />;
}
/** 20: a card or section title. */
export function Title(props: Preset): ReactElement {
  return <AppText variant="title" {...props} />;
}
/** 17: running text. */
export function Body(props: Preset): ReactElement {
  return <AppText variant="body" {...props} />;
}
/** 15: captions and secondary lines. Secondary colour unless a tone is given. */
export function Small({ tone = 'textSecondary', ...props }: Preset): ReactElement {
  return <AppText variant="small" tone={tone} {...props} />;
}
