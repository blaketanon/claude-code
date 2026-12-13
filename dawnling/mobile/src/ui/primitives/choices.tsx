// Things the user picks from: large option buttons (one answer per screen, with auto-advance), tick rows,
// chips, a small non-interactive tag and a segmented control. A selection is always marked with a tick or a
// filled mark as well as colour (spec 12.8 rule 6), and every target is at least 48 dp.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { MIN_TARGET } from '@/contracts/theme/tokens';

import { useCalm, useTheme } from '../theme/ThemeProvider';
import { chosenProps, spaceKeyProps } from './a11y';
import { AppText, Small } from './AppText';
import { Icon } from './Icon';
import type { IconName } from './Icon';

// ---------------------------------------------------------------------------------------------------
// Option buttons and the single-answer list
// ---------------------------------------------------------------------------------------------------

function Mark({ shape, on }: { shape: 'round' | 'square'; on: boolean }): ReactElement {
  const theme = useTheme();
  return (
    <View
      aria-hidden
      style={{
        width: 24,
        height: 24,
        borderRadius: shape === 'round' ? theme.radii.pill : 6,
        borderWidth: 2,
        borderColor: on ? theme.colors.action : theme.derived.border,
        backgroundColor: on ? theme.colors.action : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {on ? <Icon name="check" size={16} color={theme.colors.onAction} strokeWidth={3} /> : null}
    </View>
  );
}

export interface OptionButtonProps {
  label: string;
  /** A smaller line under the label. */
  detail?: string;
  selected: boolean;
  onPress: () => void;
  /** 'radio' (one of several) or 'checkbox' (any number). */
  kind?: 'radio' | 'checkbox';
  disabled?: boolean;
  testID?: string;
}

/** One large answer: the whole row is the target. */
export function OptionButton({ label, detail, selected, onPress, kind = 'radio', disabled = false, testID }: OptionButtonProps): ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole={kind}
      accessibilityLabel={detail ? `${label}. ${detail}` : label}
      aria-checked={selected}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      {...spaceKeyProps(onPress, disabled)}
      style={({ pressed }) => ({
        minHeight: MIN_TARGET + theme.spacing.sm,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.md,
        paddingHorizontal: theme.spacing.lg,
        paddingVertical: theme.spacing.md,
        borderRadius: theme.radii.lg,
        borderWidth: 2,
        borderColor: selected ? theme.colors.action : theme.derived.border,
        backgroundColor: selected ? theme.derived.selected : theme.colors.surface,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
      })}
    >
      <Mark shape={kind === 'radio' ? 'round' : 'square'} on={selected} />
      <View style={{ flex: 1 }}>
        <AppText weight="medium">{label}</AppText>
        {detail ? <Small>{detail}</Small> : null}
      </View>
    </Pressable>
  );
}

export interface ChoiceOption<V extends string> {
  value: V;
  label: string;
  detail?: string;
  testID?: string;
}

export interface ChoiceListProps<V extends string> {
  options: readonly ChoiceOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  /**
   * Auto-advance: called once, shortly after a choice (so the tick is seen first; at once when motion is
   * calmed). While it is pending further taps are ignored, so a double tap cannot answer the next screen.
   */
  onAdvance?: (value: V) => void;
  /** Milliseconds between the tap and `onAdvance`. Default 200. */
  advanceDelayMs?: number;
  /** The question, for screen readers. */
  accessibilityLabel?: string;
  testID?: string;
}

/** A column of large option buttons with exactly one answer. */
export function ChoiceList<V extends string>({
  options, value, onChange, onAdvance, advanceDelayMs = 200, accessibilityLabel, testID,
}: ChoiceListProps<V>): ReactElement {
  const theme = useTheme();
  const calm = useCalm();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [advancing, setAdvancing] = useState(false);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    []
  );

  const choose = (next: V): void => {
    if (advancing) return;
    onChange(next);
    if (!onAdvance) return;
    if (calm || advanceDelayMs <= 0) {
      onAdvance(next);
      return;
    }
    setAdvancing(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setAdvancing(false);
      onAdvance(next);
    }, advanceDelayMs);
  };

  return (
    <View testID={testID} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={{ gap: theme.spacing.md }}>
      {options.map((option) => (
        <OptionButton
          key={option.value}
          testID={option.testID}
          label={option.label}
          detail={option.detail}
          selected={option.value === value}
          onPress={() => choose(option.value)}
        />
      ))}
    </View>
  );
}

/** A tick row: any number may be ticked. */
export function CheckRow(props: Omit<OptionButtonProps, 'kind'>): ReactElement {
  return <OptionButton {...props} kind="checkbox" />;
}

// ---------------------------------------------------------------------------------------------------
// Chips, tags, segments
// ---------------------------------------------------------------------------------------------------

export interface ChipProps {
  label: string;
  onPress: () => void;
  /** Leave undefined for a chip that is an action, not a choice. */
  selected?: boolean;
  icon?: IconName;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  /** How screen readers name it. Default: 'button'. */
  role?: 'button' | 'radio' | 'checkbox' | 'link';
}

/** A pill: a reason chip, a trigger tag, an offer. */
export function Chip({ label, onPress, selected, icon, disabled = false, testID, accessibilityLabel, role = 'button' }: ChipProps): ReactElement {
  const theme = useTheme();
  const on = selected === true;
  const glyph: IconName | undefined = on ? 'check' : icon;
  const isChoice = role === 'radio' || role === 'checkbox';
  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? label}
      aria-disabled={disabled}
      // A radio or tick box is checked or not; a button chip that stands for a choice made is "chosen".
      {...(isChoice ? { 'aria-checked': on } : chosenProps(selected, role))}
      disabled={disabled}
      onPress={onPress}
      {...(isChoice ? spaceKeyProps(onPress, disabled) : null)}
      style={({ pressed }) => ({
        minHeight: MIN_TARGET,
        minWidth: MIN_TARGET,
        // Never wider than its row: at large text the words wrap inside the chip instead of running off the edge.
        maxWidth: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: theme.spacing.xs,
        paddingHorizontal: theme.spacing.lg,
        paddingVertical: theme.spacing.sm,
        borderRadius: theme.radii.pill,
        borderWidth: 2,
        borderColor: on ? theme.colors.action : theme.derived.border,
        backgroundColor: on ? theme.derived.selected : theme.colors.surface,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
      })}
    >
      {glyph ? <Icon name={glyph} size={18} color={theme.colors.action} /> : null}
      <View style={{ flexShrink: 1 }}>
        <AppText variant="small" weight="medium" tone="text">
          {label}
        </AppText>
      </View>
    </Pressable>
  );
}

export interface TagProps {
  label: string;
  /** What a screen reader says instead of the visible letters (e.g. "Written by AI" for "AI"). */
  accessibilityLabel?: string;
  testID?: string;
}

/** A small outlined label that is not a control: "AI", "offline voice", "Not saved.". */
export function Tag({ label, accessibilityLabel, testID }: TagProps): ReactElement {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      accessible
      // A browser only reads an aria-label on an element with a role; a labelled image is the reliable one.
      accessibilityRole={Platform.OS === 'web' && accessibilityLabel !== undefined ? 'image' : 'text'}
      accessibilityLabel={accessibilityLabel ?? label}
      style={{
        alignSelf: 'flex-start',
        maxWidth: '100%',
        paddingHorizontal: theme.spacing.sm,
        paddingVertical: 2,
        borderRadius: theme.radii.pill,
        borderWidth: 1.5,
        borderColor: theme.derived.border,
      }}
    >
      <AppText variant="small" weight="medium" tone="textSecondary">
        {label}
      </AppText>
    </View>
  );
}

export interface Segment<V extends string> {
  value: V;
  label: string;
  testID?: string;
}

export interface SegmentedControlProps<V extends string> {
  segments: readonly Segment<V>[];
  value: V;
  onChange: (value: V) => void;
  accessibilityLabel?: string;
  testID?: string;
}

/** Two to four choices side by side (theme, today or yesterday). They wrap onto more lines at large text. */
export function SegmentedControl<V extends string>({ segments, value, onChange, accessibilityLabel, testID }: SegmentedControlProps<V>): ReactElement {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
    >
      {segments.map((segment) => {
        const on = segment.value === value;
        return (
          <Pressable
            key={segment.value}
            testID={segment.testID}
            accessibilityRole="radio"
            accessibilityLabel={segment.label}
            aria-checked={on}
            onPress={() => onChange(segment.value)}
            {...spaceKeyProps(() => onChange(segment.value))}
            style={({ pressed }) => ({
              // Sized by its own words and then stretched: a segment that does not fit moves to the next
              // line whole, instead of breaking a word in the middle.
              flexGrow: 1,
              flexBasis: 'auto',
              maxWidth: '100%',
              minWidth: 88,
              minHeight: MIN_TARGET,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: theme.spacing.xs,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: theme.spacing.sm,
              borderRadius: theme.radii.md,
              borderWidth: 2,
              borderColor: on ? theme.colors.action : theme.derived.border,
              backgroundColor: on ? theme.derived.selected : theme.colors.surface,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            {on ? <Icon name="check" size={18} color={theme.colors.action} /> : null}
            <View style={{ flexShrink: 1 }}>
              <AppText variant="small" weight="medium" align="center">
                {segment.label}
              </AppText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
