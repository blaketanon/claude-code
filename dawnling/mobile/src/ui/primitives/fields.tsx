// Inputs: a text field with a character count, a stepper, a toggle row, a list row, an inline select, and
// numeric date and time parts (a date of birth is three plain number fields: nothing is pre-filled, nothing
// is stored here). All words come in through props; the kit has no copy of its own for these.
import { useRef, useState } from 'react';
import type { ComponentRef, ReactElement, ReactNode } from 'react';
import { Pressable, ScrollView, TextInput, View, useWindowDimensions } from 'react-native';
import type { TextInputProps } from 'react-native';

import { TEST_IDS } from '@/contracts/testIds';
import { MIN_TARGET, lineHeight } from '@/contracts/theme/tokens';

import { useTheme } from '../theme/ThemeProvider';
import { spaceKeyProps } from './a11y';
import { AppText, Small } from './AppText';
import { IconButton } from './Button';
import { OptionButton } from './choices';
import { Icon } from './Icon';

// ---------------------------------------------------------------------------------------------------
// Text field
// ---------------------------------------------------------------------------------------------------

/** Number of Unicode code points: the same definition of "characters" as every length limit in the contracts. */
export function countChars(text: string): number {
  return Array.from(text).length;
}

/** `text` cut to at most `max` code points (never through the middle of a surrogate pair). */
export function clipToChars(text: string, max: number): string {
  if (text.length <= max) return text;
  return [...text].slice(0, max).join('');
}

/** A problem with a field's value: a mark and words (never colour alone), announced when it appears. */
function FieldError({ message }: { message: string }): ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: theme.spacing.xs, alignItems: 'flex-start' }}>
      <View style={{ paddingTop: 2 }}>
        <Icon name="info" size={16} color={theme.colors.text} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="small" weight="medium" role="alert" accessibilityLiveRegion="polite">
          {message}
        </AppText>
      </View>
    </View>
  );
}

export interface TextFieldProps {
  /** Always given: shown above the field unless `hideLabel`, and read by screen readers either way. */
  label: string;
  hideLabel?: boolean;
  value: string;
  onChangeText: (text: string) => void;
  /** Limit in characters (code points). The field enforces it and shows "used / max" under the box. */
  maxLength?: number;
  /** How a screen reader says the count, from the screen's copy: (used, max) => "12 of 280 characters". */
  countLabel?: (used: number, max: number) => string;
  multiline?: boolean;
  /**
   * An example shown inside the empty field. A one-line field cannot wrap it, so once the OS text size is
   * large enough to cut it off (`PLACEHOLDER_INSIDE_MAX_FONT_SCALE`) it is shown as a line under the field instead.
   */
  placeholder?: string;
  /** A line under the field. */
  helper?: string;
  /** A problem with the value: shown with a mark and announced; never by colour alone. */
  error?: string;
  secureTextEntry?: boolean;
  editable?: boolean;
  keyboardType?: TextInputProps['keyboardType'];
  inputMode?: TextInputProps['inputMode'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  autoComplete?: TextInputProps['autoComplete'];
  autoCorrect?: boolean;
  returnKeyType?: TextInputProps['returnKeyType'];
  onSubmitEditing?: () => void;
  onBlur?: () => void;
  testID?: string;
}

/**
 * Up to this OS text scale a one-line field keeps its placeholder inside. Above it the example would be cut
 * at the field's edge (a one-line input cannot wrap), so it moves under the field (12.8 rule 5).
 */
export const PLACEHOLDER_INSIDE_MAX_FONT_SCALE = 1.3;

export function TextField({
  label, hideLabel = false, value, onChangeText, maxLength, countLabel, multiline = false, placeholder, helper, error, secureTextEntry,
  editable = true, keyboardType, inputMode, autoCapitalize, autoComplete, autoCorrect, returnKeyType, onSubmitEditing, onBlur, testID,
}: TextFieldProps): ReactElement {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  const used = countChars(value);
  const fontSize = theme.typeScale.body;
  const placeholderBelow = placeholder !== undefined && placeholder !== '' && !multiline && fontScale > PLACEHOLDER_INSIDE_MAX_FONT_SCALE;
  return (
    <View style={{ gap: theme.spacing.xs }}>
      {hideLabel ? null : (
        <AppText variant="small" weight="medium">
          {label}
        </AppText>
      )}
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        accessibilityHint={error ?? helper}
        value={value}
        onChangeText={(text) => onChangeText(maxLength === undefined ? text : clipToChars(text, maxLength))}
        multiline={multiline}
        placeholder={placeholderBelow ? undefined : placeholder}
        placeholderTextColor={theme.colors.textSecondary}
        secureTextEntry={secureTextEntry}
        editable={editable}
        keyboardType={keyboardType}
        inputMode={inputMode}
        autoCapitalize={autoCapitalize}
        autoComplete={autoComplete}
        autoCorrect={autoCorrect}
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          onBlur?.();
        }}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={{
          minHeight: multiline ? MIN_TARGET * 2 : MIN_TARGET,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.md,
          borderRadius: theme.radii.md,
          borderWidth: focused || error ? 3 : 2,
          borderColor: focused ? theme.colors.action : theme.derived.border,
          backgroundColor: theme.colors.surface,
          color: theme.colors.text,
          fontSize,
          lineHeight: lineHeight(fontSize),
          opacity: editable ? 1 : 0.6,
        }}
      />
      {placeholderBelow && value === '' ? <Small testID={testID ? `${testID}-example` : undefined}>{placeholder}</Small> : null}
      {error ? <FieldError message={error} /> : null}
      {helper || maxLength !== undefined ? (
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
          <View style={{ flex: 1 }}>{helper ? <Small>{helper}</Small> : null}</View>
          {maxLength !== undefined ? (
            <Small testID={testID ? `${testID}-count` : undefined} accessibilityLabel={countLabel ? countLabel(used, maxLength) : undefined}>
              {`${used} / ${maxLength}`}
            </Small>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------
// Stepper
// ---------------------------------------------------------------------------------------------------

/** `value` moved by `delta` and held inside [min, max], free of floating-point dust (0.1 + 0.2). */
export function stepValue(value: number, delta: number, min: number, max: number): number {
  const next = Math.round((value + delta) * 1e6) / 1e6;
  return Math.min(max, Math.max(min, next));
}

export interface StepperProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** What is shown between the keys, e.g. (3) => "3 units". Default: the number. */
  formatValue?: (value: number) => string;
  /** Spoken names of the two keys, from the screen's copy ("One less", "One more"). */
  decreaseLabel: string;
  increaseLabel: string;
  /** A visible label above the control; also names the value for screen readers. */
  label?: string;
  testIDs?: { down?: string; up?: string; value?: string };
}

/** Minus, the value, plus: two 48 dp keys, one tap per step. */
export function Stepper({
  value, onChange, min = 0, max = Number.MAX_SAFE_INTEGER, step = 1, formatValue, decreaseLabel, increaseLabel, label, testIDs,
}: StepperProps): ReactElement {
  const theme = useTheme();
  const shown = formatValue ? formatValue(value) : String(value);
  return (
    <View style={{ gap: theme.spacing.xs }}>
      {label ? (
        <AppText variant="small" weight="medium">
          {label}
        </AppText>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
        <IconButton
          testID={testIDs?.down}
          icon="minus"
          outlined
          accessibilityLabel={decreaseLabel}
          disabled={value <= min}
          onPress={() => onChange(stepValue(value, -step, min, max))}
        />
        <View style={{ flex: 1, minHeight: MIN_TARGET, alignItems: 'center', justifyContent: 'center' }}>
          <AppText
            testID={testIDs?.value}
            variant="heading"
            align="center"
            accessibilityLiveRegion="polite"
            accessibilityLabel={label ? `${label}: ${shown}` : shown}
          >
            {shown}
          </AppText>
        </View>
        <IconButton
          testID={testIDs?.up}
          icon="plus"
          outlined
          accessibilityLabel={increaseLabel}
          disabled={value >= max}
          onPress={() => onChange(stepValue(value, step, min, max))}
        />
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------
// Toggle row and list row
// ---------------------------------------------------------------------------------------------------

export interface ToggleRowProps {
  label: string;
  detail?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  testID?: string;
}

/** A setting that is on or off. The whole row is the switch; the knob's side and its tick show the state. */
export function ToggleRow({ label, detail, value, onValueChange, disabled = false, testID }: ToggleRowProps): ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={detail ? `${label}. ${detail}` : label}
      aria-checked={value}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      {...spaceKeyProps(() => onValueChange(!value), disabled)}
      style={({ pressed }) => ({
        minHeight: MIN_TARGET + theme.spacing.sm,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.md,
        paddingVertical: theme.spacing.sm,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
      })}
    >
      <View style={{ flex: 1 }}>
        <AppText weight="medium">{label}</AppText>
        {detail ? <Small>{detail}</Small> : null}
      </View>
      <View
        aria-hidden
        style={{
          width: 56,
          height: 32,
          borderRadius: theme.radii.pill,
          borderWidth: 2,
          borderColor: value ? theme.colors.action : theme.derived.border,
          backgroundColor: value ? theme.colors.action : 'transparent',
          justifyContent: 'center',
          alignItems: value ? 'flex-end' : 'flex-start',
          paddingHorizontal: 2,
        }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: theme.radii.pill,
            backgroundColor: value ? theme.colors.onAction : theme.derived.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {value ? <Icon name="check" size={14} color={theme.colors.action} strokeWidth={3} /> : null}
        </View>
      </View>
    </Pressable>
  );
}

export interface ListRowProps {
  title: string;
  detail?: string;
  /** A short value at the right edge ("On", "United Kingdom"). */
  value?: string;
  /** With a handler the row is a button and shows a chevron. */
  onPress?: () => void;
  /** Something drawn before the title (a small picture, a mark). Decoration only. */
  leading?: ReactNode;
  testID?: string;
}

export function ListRow({ title, detail, value, onPress, leading, testID }: ListRowProps): ReactElement {
  const theme = useTheme();
  const content = (
    <>
      {leading}
      {/* The title and the value share a line while both fit. When they no longer do (a long title, large
          text) the value moves to a line of its own under the title, instead of squeezing the title into a
          column so narrow that its words break. */}
      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: theme.spacing.md, rowGap: 2 }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: '60%', maxWidth: '100%' }}>
          <AppText weight="medium">{title}</AppText>
          {detail ? <Small>{detail}</Small> : null}
        </View>
        {value ? (
          <View style={{ flexShrink: 1, maxWidth: '100%' }}>
            <Small>{value}</Small>
          </View>
        ) : null}
      </View>
      {onPress ? <Icon name="chevron-right" color={theme.colors.textSecondary} /> : null}
    </>
  );
  const layout = {
    minHeight: MIN_TARGET + theme.spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  } as const;
  if (!onPress) {
    return (
      <View testID={testID} style={layout}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={[title, detail, value].filter(Boolean).join('. ')}
      onPress={onPress}
      style={({ pressed }) => ({ ...layout, opacity: pressed ? 0.7 : 1 })}
    >
      {content}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------------------------------
// Inline select (country, state or province)
// ---------------------------------------------------------------------------------------------------

export interface SelectOption<V extends string> {
  value: V;
  label: string;
}

export interface SelectFieldProps<V extends string> {
  label: string;
  options: readonly SelectOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  /** Shown while nothing is chosen. */
  placeholder?: string;
  /** Test id of the field itself; the options get `optionTestID(value)`. */
  testID?: string;
  optionTestID?: (value: V) => string;
}

/**
 * A picker that opens in place, under its own row: no native picker and no modal, so the Help button is
 * never covered (6.1). A long list scrolls inside a box of about five rows.
 */
export function SelectField<V extends string>({ label, options, value, onChange, placeholder, testID, optionTestID }: SelectFieldProps<V>): ReactElement {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value) ?? null;
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <AppText variant="small" weight="medium">
        {label}
      </AppText>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? placeholder ?? ''}`}
        aria-expanded={open}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => ({
          minHeight: MIN_TARGET,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.radii.md,
          borderWidth: 2,
          borderColor: open ? theme.colors.action : theme.derived.border,
          backgroundColor: theme.colors.surface,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <View style={{ flex: 1 }}>
          <AppText tone={current ? 'text' : 'textSecondary'}>{current?.label ?? placeholder ?? ''}</AppText>
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} color={theme.colors.text} />
      </Pressable>
      {open ? (
        <ScrollView
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          accessibilityRole="radiogroup"
          accessibilityLabel={label}
          style={{ maxHeight: 5.5 * (MIN_TARGET + theme.spacing.sm + theme.spacing.sm) }}
          contentContainerStyle={{ gap: theme.spacing.sm, paddingVertical: theme.spacing.xs }}
        >
          {options.map((option) => (
            <OptionButton
              key={option.value}
              testID={optionTestID?.(option.value)}
              label={option.label}
              selected={option.value === value}
              onPress={() => {
                onChange(option.value);
                setOpen(false);
              }}
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------
// Date and time parts
// ---------------------------------------------------------------------------------------------------

const digitsOnly = (text: string, max: number): string => text.replace(/[^0-9]/g, '').slice(0, max);

interface PartSpec<K extends string> {
  key: K;
  label: string;
  maxDigits: number;
  testID?: string;
  autoComplete?: TextInputProps['autoComplete'];
}

interface PartsRowProps<K extends string> {
  legend?: string;
  parts: readonly PartSpec<K>[];
  value: Record<K, string>;
  onChange: (value: Record<K, string>) => void;
  error?: string;
}

/** A row of short number fields; filling one moves the cursor to the next. */
function PartsRow<K extends string>({ legend, parts, value, onChange, error }: PartsRowProps<K>): ReactElement {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const inputs = useRef<(ComponentRef<typeof TextInput> | null)[]>([]);
  const [focusedKey, setFocusedKey] = useState<K | null>(null);
  const fontSize = theme.typeScale.title;
  // Boxes keep room for their digits and their label as the OS text size grows; a box that no longer fits
  // moves to the next line whole (the row wraps) instead of squeezing its label.
  const grow = Math.min(2, Math.max(1, fontScale));
  return (
    <View style={{ gap: theme.spacing.xs }} accessibilityLabel={legend}>
      {legend ? (
        <AppText variant="small" weight="medium">
          {legend}
        </AppText>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md }}>
        {parts.map((part, index) => (
          <View key={part.key} style={{ gap: theme.spacing.xs, flexGrow: part.maxDigits > 2 ? 2 : 1, flexBasis: 0, minWidth: (part.maxDigits > 2 ? 96 : 72) * grow }}>
            <Small>{part.label}</Small>
            <TextInput
              ref={(input) => {
                inputs.current[index] = input;
              }}
              testID={part.testID}
              accessibilityLabel={legend ? `${legend}: ${part.label}` : part.label}
              value={value[part.key]}
              onChangeText={(text) => {
                const next = digitsOnly(text, part.maxDigits);
                onChange({ ...value, [part.key]: next });
                if (next.length === part.maxDigits && next !== value[part.key]) inputs.current[index + 1]?.focus();
              }}
              onFocus={() => setFocusedKey(part.key)}
              onBlur={() => setFocusedKey(null)}
              keyboardType="number-pad"
              inputMode="numeric"
              autoComplete={part.autoComplete ?? 'off'}
              maxLength={part.maxDigits}
              style={{
                minHeight: MIN_TARGET,
                paddingHorizontal: theme.spacing.md,
                paddingVertical: theme.spacing.sm,
                borderRadius: theme.radii.md,
                borderWidth: focusedKey === part.key || error ? 3 : 2,
                borderColor: focusedKey === part.key ? theme.colors.action : theme.derived.border,
                backgroundColor: theme.colors.surface,
                color: theme.colors.text,
                fontSize,
                lineHeight: lineHeight(fontSize),
                textAlign: 'center',
              }}
            />
          </View>
        ))}
      </View>
      {error ? <FieldError message={error} /> : null}
    </View>
  );
}

/** The three parts as typed. Empty strings until the user types; the kit never fills a date in. */
export interface DateParts { day: string; month: string; year: string }
export const EMPTY_DATE_PARTS: DateParts = { day: '', month: '', year: '' };
export type DatePartKey = keyof DateParts;

/**
 * The typed parts as numbers, or null while any part is missing or the three do not name a real calendar
 * day (31 April, 29 February in a common year, year before 1900). It does not judge age or "in the future":
 * that is `GateCommands`' job. The result is for passing straight to a command; never store it.
 */
export function parseDateParts(parts: DateParts): { year: number; month: number; day: number } | null {
  if (!/^\d{1,2}$/.test(parts.day) || !/^\d{1,2}$/.test(parts.month) || !/^\d{4}$/.test(parts.year)) return null;
  const day = Number(parts.day);
  const month = Number(parts.month);
  const year = Number(parts.year);
  if (year < 1900 || month < 1 || month > 12 || day < 1) return null;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= daysInMonth ? { year, month, day } : null;
}

export interface DatePartsFieldProps {
  /** Names the group ("Date of birth"). */
  legend?: string;
  value: DateParts;
  onChange: (value: DateParts) => void;
  /** The word above each box, from the screen's copy. */
  labels: Record<DatePartKey, string>;
  /** Left-to-right order. Default day, month, year; pass ['month', 'day', 'year'] where that is the habit. */
  order?: readonly DatePartKey[];
  /** Default: the date-of-birth ids of TEST_IDS.onboarding. */
  testIDs?: Partial<Record<DatePartKey, string>>;
  /** Set to 'birth' on a date-of-birth field so the platform may offer the user's own details. Default off. */
  autoComplete?: 'birth' | 'off';
  error?: string;
}

const BIRTH_AUTOCOMPLETE: Record<DatePartKey, TextInputProps['autoComplete']> = { day: 'birthdate-day', month: 'birthdate-month', year: 'birthdate-year' };

/** Day, month and year as three number fields: usable for a date of birth without a native picker. */
export function DatePartsField({ legend, value, onChange, labels, order = ['day', 'month', 'year'], testIDs, autoComplete = 'off', error }: DatePartsFieldProps): ReactElement {
  const ids: Record<DatePartKey, string> = {
    day: testIDs?.day ?? TEST_IDS.onboarding.dobDay,
    month: testIDs?.month ?? TEST_IDS.onboarding.dobMonth,
    year: testIDs?.year ?? TEST_IDS.onboarding.dobYear,
  };
  const parts = order.map((key) => ({
    key,
    label: labels[key],
    maxDigits: key === 'year' ? 4 : 2,
    testID: ids[key],
    autoComplete: autoComplete === 'birth' ? BIRTH_AUTOCOMPLETE[key] : undefined,
  }));
  return <PartsRow legend={legend} parts={parts} value={value} onChange={onChange} error={error} />;
}

export interface TimeParts { hour: string; minute: string }
export const EMPTY_TIME_PARTS: TimeParts = { hour: '', minute: '' };

/** 'HH:mm' (24-hour) for typed parts, or null while they are incomplete or out of range. */
export function parseTimeParts(parts: TimeParts): string | null {
  if (!/^\d{1,2}$/.test(parts.hour) || !/^\d{1,2}$/.test(parts.minute)) return null;
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** The parts of an 'HH:mm' string, for showing a stored time in the field. */
export function timePartsOf(time: string | null): TimeParts {
  const match = time === null ? null : /^(\d{2}):(\d{2})$/.exec(time);
  return match === null ? EMPTY_TIME_PARTS : { hour: match[1], minute: match[2] };
}

export interface TimePartsFieldProps {
  legend?: string;
  value: TimeParts;
  onChange: (value: TimeParts) => void;
  labels: { hour: string; minute: string };
  testIDs?: { hour?: string; minute?: string };
  error?: string;
}

/** Hour and minute on the 24-hour clock as two number fields (the daily note time, quiet hours). */
export function TimePartsField({ legend, value, onChange, labels, testIDs, error }: TimePartsFieldProps): ReactElement {
  const parts = [
    { key: 'hour' as const, label: labels.hour, maxDigits: 2, testID: testIDs?.hour },
    { key: 'minute' as const, label: labels.minute, maxDigits: 2, testID: testIDs?.minute },
  ];
  return <PartsRow legend={legend} parts={parts} value={value} onChange={onChange} error={error} />;
}
