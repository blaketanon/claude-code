// Things that tell the user something: a banner, a progress ring and the companion's speech bubble.
import type { ReactElement, ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { TEST_IDS } from '@/contracts/testIds';
import type { ColorTokens } from '@/contracts/theme/tokens';

import { useTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';
import { Button, IconButton } from './Button';
import { Icon } from './Icon';

export interface BannerAction {
  label: string;
  onPress: () => void;
  testID?: string;
}

export interface BannerProps {
  /** Names the banner: its test id is `TEST_IDS.banner(kind)` unless `testID` is given. */
  kind: string;
  text: string;
  /** One optional button under the text. */
  action?: BannerAction;
  /**
   * A second answer in words beside `action`, for a banner that asks a question ("Show numbers for
   * {country}?": show them, or keep these). Drawn quieter than `action`, never as a bare close mark.
   */
  secondAction?: BannerAction;
  /** With a handler the banner can be closed; `dismissLabel` is the spoken name of the close button. */
  onDismiss?: () => void;
  dismissLabel?: string;
  testID?: string;
}

/** A plain notice across the screen: an information mark and words, never colour alone. Not for safety content. */
export function Banner({ kind, text, action, secondAction, onDismiss, dismissLabel, testID }: BannerProps): ReactElement {
  const theme = useTheme();
  return (
    <View
      testID={testID ?? TEST_IDS.banner(kind)}
      role="status"
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: theme.spacing.sm,
        padding: theme.spacing.md,
        borderRadius: theme.radii.md,
        borderWidth: 2,
        borderColor: theme.derived.border,
        backgroundColor: theme.colors.surface,
      }}
    >
      <View style={{ paddingTop: 2 }}>
        <Icon name="info" color={theme.colors.text} />
      </View>
      <View style={{ flex: 1, gap: theme.spacing.sm }}>
        <AppText>{text}</AppText>
        {action || secondAction ? (
          // Side by side while they fit; one under the other at large text. Neither can be wider than the banner.
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.spacing.sm }}>
            {action ? (
              <Button variant="secondary" label={action.label} onPress={action.onPress} testID={action.testID} fullWidth={false} style={{ maxWidth: '100%' }} />
            ) : null}
            {secondAction ? (
              <Button variant="quiet" label={secondAction.label} onPress={secondAction.onPress} testID={secondAction.testID} style={{ maxWidth: '100%' }} />
            ) : null}
          </View>
        ) : null}
      </View>
      {onDismiss && dismissLabel ? <IconButton icon="close" accessibilityLabel={dismissLabel} onPress={onDismiss} /> : null}
    </View>
  );
}

export interface ProgressRingProps {
  /** 0 to 1; values outside are held to the ends. */
  progress: number;
  /** What the ring measures, for screen readers ("Progress to the next stage"). */
  accessibilityLabel: string;
  /** Diameter in dp at the standard text size. Default 72. */
  size?: number;
  strokeWidth?: number;
  /** `action` for growth, `gauge` for the cut-back budget. Never red. */
  color?: Extract<keyof ColorTokens, 'action' | 'gauge' | 'sos'>;
  /** Drawn in the middle: the number or word the ring stands for (a ring alone would be colour and shape only). */
  children?: ReactNode;
  testID?: string;
}

/** A static ring. The value is exposed as a progress bar; the drawing itself is hidden from screen readers. */
export function ProgressRing({ progress, accessibilityLabel, size = 72, strokeWidth = 8, color = 'action', children, testID }: ProgressRingProps): ReactElement {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const held = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  // The ring grows with the OS text size (up to double), so the words inside it are never clipped (12.8 rule 5).
  const drawn = Math.round(size * Math.min(2, Math.max(1, fontScale)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(held * 100)}
      style={{ width: drawn, height: drawn, alignItems: 'center', justifyContent: 'center' }}
    >
      <View aria-hidden style={{ position: 'absolute', left: 0, top: 0 }}>
        <Svg width={drawn} height={drawn} viewBox={`0 0 ${size} ${size}`}>
          <Circle cx={size / 2} cy={size / 2} r={radius} stroke={theme.derived.track} strokeWidth={strokeWidth} fill="none" />
          {held > 0 ? (
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke={theme.colors[color]}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={`${circumference * held} ${circumference}`}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          ) : null}
        </Svg>
      </View>
      {children}
    </View>
  );
}

export interface BubbleProps {
  /** The companion's line: real text, never a picture of text (12.8 rule 3). */
  children: ReactNode;
  /** Drawn under the line, inside the bubble: the "AI" tag and report control, an offer chip. */
  footer?: ReactNode;
  testID?: string;
}

/** The companion's speech bubble (Home arrival note, check-in reaction, Talk). */
export function Bubble({ children, footer, testID }: BubbleProps): ReactElement {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      style={{
        alignSelf: 'stretch',
        padding: theme.spacing.lg,
        gap: theme.spacing.sm,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radii.lg,
        borderBottomLeftRadius: theme.spacing.xs,
        borderWidth: 1,
        borderColor: theme.derived.divider,
      }}
    >
      {typeof children === 'string' ? <AppText>{children}</AppText> : children}
      {footer}
    </View>
  );
}
