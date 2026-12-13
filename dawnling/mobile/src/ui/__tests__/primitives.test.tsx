// The primitives every screen shares (spec 12.8): 48 dp targets, real text that scales, selection that is
// never colour alone, no words of the kit's own.
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Dimensions, Text } from 'react-native';
import { useState } from 'react';
import type { ReactElement } from 'react';

import { TEST_IDS } from '@/contracts/testIds';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';
import { MIN_TARGET, lineHeight, typeScale } from '@/contracts/theme/tokens';

import { AppText, Body, Heading, Hero, Small, Title } from '../primitives/AppText';
import { Button, IconButton } from '../primitives/Button';
import type { ButtonVariant } from '../primitives/Button';
import { CheckRow, Chip, ChoiceList, OptionButton, SegmentedControl, Tag } from '../primitives/choices';
import { Banner, Bubble, ProgressRing } from '../primitives/feedback';
import {
  DatePartsField, EMPTY_DATE_PARTS, ListRow, PLACEHOLDER_INSIDE_MAX_FONT_SCALE, SelectField, Stepper, TextField, TimePartsField, ToggleRow, clipToChars,
  countChars, parseDateParts, parseTimeParts, stepValue, timePartsOf,
} from '../primitives/fields';
import type { DateParts } from '../primitives/fields';
import { Card, Divider, HStack, ScreenBody, SectionHeader, VStack } from '../primitives/layout';
import { Calm, Dark, Moving, Themed, styleOf } from './testkit';

describe('text', () => {
  it('uses the five sizes of the type scale with line height 1.4 and never fixes a height', async () => {
    await renderWithPorts(
      <>
        <Small testID="small">s</Small>
        <Body testID="body">b</Body>
        <Title testID="title">t</Title>
        <Heading testID="heading">h</Heading>
        <Hero testID="hero">H</Hero>
      </>,
      { wrapper: Themed }
    );
    const sizes = ['small', 'body', 'title', 'heading', 'hero'].map((id) => styleOf(screen.getByTestId(id)));
    expect(sizes.map((style) => style.fontSize)).toEqual([15, 17, 20, 24, 32]);
    for (const style of sizes) {
      expect(style.lineHeight).toBe(lineHeight(style.fontSize as number));
      expect(style.height).toBeUndefined();
    }
    expect(typeScale).toEqual({ small: 15, body: 17, title: 20, heading: 24, hero: 32 });
    // Text scales with the OS setting: nothing switches scaling off.
    expect(screen.getByTestId('body').props.allowFontScaling).not.toBe(false);
    expect(screen.getByTestId('heading').props.accessibilityRole).toBe('header');
    expect(screen.getByTestId('small')).toHaveStyle({ color: '#5A5F6E' });
  });

  it('follows the theme', async () => {
    await renderWithPorts(<AppText testID="t">x</AppText>, { wrapper: Dark });
    expect(screen.getByTestId('t')).toHaveStyle({ color: '#F4F1EA' });
  });
});

describe('Button', () => {
  it.each<ButtonVariant>(['primary', 'secondary', 'quiet', 'emergency', 'sos'])('%s is at least 48 x 48 dp and grows with its text', async (variant) => {
    const onPress = jest.fn();
    await renderWithPorts(<Button testID="b" variant={variant} label="Check in" onPress={onPress} />, { wrapper: Themed });
    const button = screen.getByTestId('b');
    const style = styleOf(button);
    expect(style.minHeight).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(style.minWidth).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(style.height).toBeUndefined();
    expect(button.props.accessibilityLabel).toBe('Check in');
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('red belongs to the emergency variant only', async () => {
    await renderWithPorts(
      <>
        <Button testID="primary" variant="primary" label="a" onPress={() => {}} />
        <Button testID="secondary" variant="secondary" label="a" onPress={() => {}} />
        <Button testID="quiet" variant="quiet" label="a" onPress={() => {}} />
        <Button testID="sos" variant="sos" label="a" onPress={() => {}} />
        <Button testID="emergency" variant="emergency" label="a" onPress={() => {}} />
      </>,
      { wrapper: Themed }
    );
    expect(styleOf(screen.getByTestId('emergency')).backgroundColor).toBe('#B3261E');
    for (const id of ['primary', 'secondary', 'quiet', 'sos']) expect(JSON.stringify(styleOf(screen.getByTestId(id)))).not.toContain('#B3261E');
    expect(styleOf(screen.getByTestId('primary')).backgroundColor).toBe('#1F6F6B');
    expect(styleOf(screen.getByTestId('sos')).backgroundColor).toBe('#6B3FA0');
    // A quiet button is underlined, not coloured only. It LOOKS like a link but is announced as a button.
    expect(styleOf(within(screen.getByTestId('quiet')).getByText('a')).textDecorationLine).toBe('underline');
    expect(screen.getByTestId('quiet').props.accessibilityRole).toBe('button');
  });

  it('is announced as a button whatever it looks like, and as a link only where the screen says the press navigates', async () => {
    await renderWithPorts(
      <>
        <Button testID="acts" variant="quiet" label="I'm okay" onPress={() => {}} />
        <Button testID="goes" variant="quiet" role="link" label="More than a craving?" onPress={() => {}} />
        <Button testID="primary" label="Check in" onPress={() => {}} />
      </>,
      { wrapper: Themed }
    );
    expect(screen.getByTestId('acts').props.accessibilityRole).toBe('button');
    expect(screen.getByTestId('goes').props.accessibilityRole).toBe('link');
    expect(screen.getByTestId('primary').props.accessibilityRole).toBe('button');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('does nothing while disabled and says so to screen readers', async () => {
    const onPress = jest.fn();
    await renderWithPorts(<Button testID="b" label="Next" onPress={onPress} disabled />, { wrapper: Themed });
    expect(screen.getByTestId('b')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('b'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('an icon-only button is a 48 dp square with a spoken name', async () => {
    await renderWithPorts(<IconButton testID="b" icon="close" accessibilityLabel="Close" onPress={() => {}} />, { wrapper: Themed });
    expect(styleOf(screen.getByTestId('b'))).toMatchObject({ width: MIN_TARGET, height: MIN_TARGET });
    expect(screen.getByLabelText('Close')).toBeTruthy();
  });
});

describe('ChoiceList and option buttons', () => {
  const options = [
    { value: 'yes', label: 'Yes', testID: 'opt-yes' },
    { value: 'no', label: 'No', testID: 'opt-no' },
    { value: 'prefer_not_to_say', label: 'Prefer not to say', detail: 'We will ask again later', testID: 'opt-pnts' },
  ] as const;

  it('is a radio group of large targets; the choice is a checked radio with a tick, not colour alone', async () => {
    function Probe(): ReactElement {
      return <ChoiceList testID="list" options={options} value="no" onChange={() => {}} accessibilityLabel="Do you ever drink in the morning?" />;
    }
    await renderWithPorts(<Probe />, { wrapper: Themed });
    expect(screen.getByTestId('list').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByTestId('list').props.accessibilityLabel).toBe('Do you ever drink in the morning?');
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByTestId('opt-no')).toBeChecked();
    expect(screen.getByTestId('opt-yes')).not.toBeChecked();
    for (const id of ['opt-yes', 'opt-no', 'opt-pnts']) expect(styleOf(screen.getByTestId(id)).minHeight).toBeGreaterThanOrEqual(MIN_TARGET);
    // The tick is drawn only in the chosen row: its mark holds the glyph, the others' marks are empty.
    const markOf = (id: string) => {
      const mark = screen.getByTestId(id).children[0];
      if (typeof mark === 'string') throw new Error('expected the mark');
      return mark;
    };
    expect(markOf('opt-no').children).toHaveLength(1);
    expect(markOf('opt-yes').children).toHaveLength(0);
    expect(screen.getByTestId('opt-pnts').props.accessibilityLabel).toBe('Prefer not to say. We will ask again later');
  });

  it('auto-advances once, shortly after the tap, and ignores a second tap while it is pending', async () => {
    jest.useFakeTimers();
    try {
      const onChange = jest.fn();
      const onAdvance = jest.fn();
      await renderWithPorts(<ChoiceList options={options} value={null} onChange={onChange} onAdvance={onAdvance} advanceDelayMs={200} />, { wrapper: Moving });
      await fireEvent.press(screen.getByTestId('opt-yes'));
      await fireEvent.press(screen.getByTestId('opt-no'));
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('yes');
      expect(onAdvance).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(200);
      });
      expect(onAdvance).toHaveBeenCalledTimes(1);
      expect(onAdvance).toHaveBeenCalledWith('yes');
      // After advancing, the list accepts a tap again (the user came back to change the answer).
      await fireEvent.press(screen.getByTestId('opt-no'));
      expect(onChange).toHaveBeenLastCalledWith('no');
    } finally {
      jest.useRealTimers();
    }
  });

  it('advances at once when motion is calmed, and never without a handler', async () => {
    const onAdvance = jest.fn();
    const first = await renderWithPorts(<ChoiceList options={options} value={null} onChange={() => {}} onAdvance={onAdvance} />, { wrapper: Calm });
    await fireEvent.press(screen.getByTestId('opt-pnts'));
    expect(onAdvance).toHaveBeenCalledWith('prefer_not_to_say');
    await first.unmount();

    const onChange = jest.fn();
    await renderWithPorts(<ChoiceList options={options} value={null} onChange={onChange} />, { wrapper: Moving });
    await fireEvent.press(screen.getByTestId('opt-yes'));
    await fireEvent.press(screen.getByTestId('opt-no'));
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('does not advance after it has left the screen', async () => {
    jest.useFakeTimers();
    try {
      const onAdvance = jest.fn();
      const view = await renderWithPorts(<ChoiceList options={options} value={null} onChange={() => {}} onAdvance={onAdvance} />, { wrapper: Moving });
      await fireEvent.press(screen.getByTestId('opt-yes'));
      await view.unmount();
      jest.advanceTimersByTime(1000);
      expect(onAdvance).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('tick rows, chips and segments report their state', async () => {
    const onPress = jest.fn();
    const onChange = jest.fn();
    await renderWithPorts(
      <>
        <CheckRow testID="check" label="Fever" selected onPress={onPress} />
        <OptionButton testID="radio" label="Bright" selected={false} onPress={onPress} />
        <Chip testID="chip-on" label="Stress" selected onPress={onPress} />
        <Chip testID="chip-action" label="Remember this?" onPress={onPress} />
        <Chip testID="chip-radio" label="Other" role="radio" selected={false} onPress={onPress} />
        <SegmentedControl
          testID="segments"
          accessibilityLabel="Theme"
          value="dark"
          onChange={onChange}
          segments={[
            { value: 'system', label: 'System', testID: 'seg-system' },
            { value: 'light', label: 'Light', testID: 'seg-light' },
            { value: 'dark', label: 'Dark', testID: 'seg-dark' },
          ]}
        />
        <Tag testID="tag" label="offline voice" />
      </>,
      { wrapper: Themed }
    );
    expect(screen.getByTestId('check').props.accessibilityRole).toBe('checkbox');
    expect(screen.getByTestId('check')).toBeChecked();
    expect(screen.getByTestId('radio')).not.toBeChecked();
    expect(screen.getByTestId('chip-on')).toBeSelected();
    expect(screen.getByTestId('chip-action').props.accessibilityState.selected).toBeUndefined();
    expect(screen.getByTestId('chip-radio')).not.toBeChecked();
    for (const id of ['chip-on', 'chip-action', 'seg-system', 'seg-dark']) expect(styleOf(screen.getByTestId(id)).minHeight).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(screen.getByTestId('seg-dark')).toBeChecked();
    await fireEvent.press(screen.getByTestId('seg-light'));
    expect(onChange).toHaveBeenCalledWith('light');
    expect(screen.getByTestId('tag').props.accessibilityLabel).toBe('offline voice');
    expect(screen.getByTestId('tag').props.onPress).toBeUndefined();
  });
});

describe('Stepper', () => {
  function Units(): ReactElement {
    return (
      <Stepper
        value={0.5}
        onChange={() => {}}
        step={0.5}
        min={0}
        max={1}
        label="Typical day"
        formatValue={(value) => `${value} units`}
        decreaseLabel="Less"
        increaseLabel="More"
        testIDs={{ down: TEST_IDS.onboarding.unitsStepperDown, up: TEST_IDS.onboarding.unitsStepperUp, value: TEST_IDS.onboarding.unitsStepperValue }}
      />
    );
  }

  it('has two 48 dp keys with spoken names and announces the value', async () => {
    await renderWithPorts(<Units />, { wrapper: Themed });
    const down = screen.getByTestId(TEST_IDS.onboarding.unitsStepperDown);
    const up = screen.getByTestId(TEST_IDS.onboarding.unitsStepperUp);
    expect(down.props.accessibilityLabel).toBe('Less');
    expect(up.props.accessibilityLabel).toBe('More');
    for (const key of [down, up]) expect(styleOf(key)).toMatchObject({ width: MIN_TARGET, height: MIN_TARGET });
    const value = screen.getByTestId(TEST_IDS.onboarding.unitsStepperValue);
    expect(value).toHaveTextContent('0.5 units');
    expect(value.props.accessibilityLiveRegion).toBe('polite');
    expect(value.props.accessibilityLabel).toBe('Typical day: 0.5 units');
  });

  it('steps by one tap, stops at the ends and allows zero', async () => {
    const onChange = jest.fn();
    const first = await renderWithPorts(<Stepper value={0} onChange={onChange} decreaseLabel="-" increaseLabel="+" testIDs={{ down: 'd', up: 'u' }} />, { wrapper: Themed });
    expect(screen.getByTestId('d')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('d'));
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('u'));
    expect(onChange).toHaveBeenCalledWith(1);
    await first.unmount();

    await renderWithPorts(<Stepper value={5} max={5} onChange={onChange} decreaseLabel="-" increaseLabel="+" testIDs={{ down: 'd', up: 'u' }} />, { wrapper: Themed });
    expect(screen.getByTestId('u')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('d'));
    expect(onChange).toHaveBeenLastCalledWith(4);
  });

  it('stepValue is free of floating-point dust and holds the range', () => {
    expect(stepValue(0.1, 0.2, 0, 10)).toBe(0.3);
    expect(stepValue(0, -1, 0, 10)).toBe(0);
    expect(stepValue(10, 1, 0, 10)).toBe(10);
    expect(stepValue(2.5, 0.5, 0, 10)).toBe(3);
  });
});

describe('TextField', () => {
  function Note({ initial = '' }: { initial?: string }): ReactElement {
    return <TextField testID="note" label="Note" value={initial} onChangeText={() => {}} maxLength={280} countLabel={(used, max) => `${used} of ${max} characters`} multiline />;
  }

  it('shows a visible label and the character count, with a spoken form of the count', async () => {
    await renderWithPorts(<Note initial="Rough day" />, { wrapper: Themed });
    expect(screen.getByText('Note')).toBeTruthy();
    expect(screen.getByLabelText('Note')).toBe(screen.getByTestId('note'));
    const count = screen.getByTestId('note-count');
    expect(count).toHaveTextContent('9 / 280');
    expect(count.props.accessibilityLabel).toBe('9 of 280 characters');
    expect(styleOf(screen.getByTestId('note')).minHeight).toBeGreaterThanOrEqual(MIN_TARGET);
  });

  it('enforces the limit in characters (code points), never cutting an emoji in half', async () => {
    const onChangeText = jest.fn();
    await renderWithPorts(<TextField testID="field" label="Name" value="" onChangeText={onChangeText} maxLength={5} />, { wrapper: Themed });
    await fireEvent.changeText(screen.getByTestId('field'), 'abcdefgh');
    expect(onChangeText).toHaveBeenLastCalledWith('abcde');
    await fireEvent.changeText(screen.getByTestId('field'), 'ab🌱🌱🌱🌱');
    expect(onChangeText).toHaveBeenLastCalledWith('ab🌱🌱🌱');
    expect(countChars('ab🌱🌱🌱')).toBe(5);
    expect(clipToChars('🌱🌱', 1)).toBe('🌱');
    expect(clipToChars('short', 280)).toBe('short');
    expect(countChars('')).toBe(0);
  });

  describe('placeholder at large text (12.8 rule 5)', () => {
    const setFontScale = async (fontScale: number): Promise<void> => {
      await act(async () => {
        Dimensions.set({ window: { width: 360, height: 760, scale: 2, fontScale }, screen: { width: 360, height: 760, scale: 2, fontScale } });
      });
    };
    afterEach(async () => setFontScale(1));

    function NameField({ multiline = false }: { multiline?: boolean }): ReactElement {
      const [value, setValue] = useState('');
      return <TextField testID="name" label="Name" placeholder="A name for your companion" value={value} onChangeText={setValue} multiline={multiline} />;
    }

    it('stays inside a one-line field at ordinary sizes', async () => {
      await setFontScale(1);
      await renderWithPorts(<NameField />, { wrapper: Themed });
      expect(screen.getByTestId('name').props.placeholder).toBe('A name for your companion');
      expect(screen.queryByTestId('name-example')).toBeNull();
      await setFontScale(PLACEHOLDER_INSIDE_MAX_FONT_SCALE);
      expect(screen.getByTestId('name').props.placeholder).toBe('A name for your companion');
    });

    it('moves under a one-line field at 200%, where the field would cut it off, and goes once the user types', async () => {
      await setFontScale(2);
      await renderWithPorts(<NameField />, { wrapper: Themed });
      expect(screen.getByTestId('name').props.placeholder).toBeUndefined();
      // Under the field it is ordinary text: it wraps, so nothing is clipped.
      expect(screen.getByTestId('name-example')).toHaveTextContent('A name for your companion');
      expect(screen.getByTestId('name-example').props.numberOfLines).toBeUndefined();
      await fireEvent.changeText(screen.getByTestId('name'), 'Pebb');
      expect(screen.queryByTestId('name-example')).toBeNull();
    });

    it('stays inside a multi-line field, which wraps it', async () => {
      await setFontScale(2);
      await renderWithPorts(<NameField multiline />, { wrapper: Themed });
      expect(screen.getByTestId('name').props.placeholder).toBe('A name for your companion');
      expect(screen.queryByTestId('name-example')).toBeNull();
    });
  });

  it('shows an error as words with a mark, and announces it', async () => {
    await renderWithPorts(<TextField testID="field" label="PIN" value="12" onChangeText={() => {}} error="Use 4 to 8 digits" />, { wrapper: Themed });
    expect(screen.getByText('Use 4 to 8 digits')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByTestId('field').props.accessibilityHint).toBe('Use 4 to 8 digits');
  });
});

describe('date and time parts', () => {
  function Birth({ onChange }: { onChange: (value: DateParts) => void }): ReactElement {
    return <DatePartsField legend="Date of birth" labels={{ day: 'Day', month: 'Month', year: 'Year' }} value={EMPTY_DATE_PARTS} onChange={onChange} />;
  }

  it('is three labelled number fields with the date-of-birth test ids, empty until typed', async () => {
    await renderWithPorts(<Birth onChange={() => {}} />, { wrapper: Themed });
    const day = screen.getByTestId(TEST_IDS.onboarding.dobDay);
    const month = screen.getByTestId(TEST_IDS.onboarding.dobMonth);
    const year = screen.getByTestId(TEST_IDS.onboarding.dobYear);
    expect([day, month, year].map((field) => field.props.value)).toEqual(['', '', '']);
    expect([day, month, year].map((field) => field.props.accessibilityLabel)).toEqual(['Date of birth: Day', 'Date of birth: Month', 'Date of birth: Year']);
    for (const field of [day, month, year]) {
      expect(field.props.keyboardType).toBe('number-pad');
      expect(styleOf(field).minHeight).toBeGreaterThanOrEqual(MIN_TARGET);
      // Nothing asks the platform to remember or suggest a date of birth unless a screen opts in.
      expect(field.props.autoComplete).toBe('off');
    }
    expect(screen.getByText('Day')).toBeTruthy();
    expect(screen.getByText('Year')).toBeTruthy();
  });

  it('keeps digits only and at most two (four for the year)', async () => {
    const onChange = jest.fn();
    await renderWithPorts(<Birth onChange={onChange} />, { wrapper: Themed });
    await fireEvent.changeText(screen.getByTestId(TEST_IDS.onboarding.dobDay), '3a1x9');
    expect(onChange).toHaveBeenLastCalledWith({ day: '31', month: '', year: '' });
    await fireEvent.changeText(screen.getByTestId(TEST_IDS.onboarding.dobYear), '19905');
    expect(onChange).toHaveBeenLastCalledWith({ day: '', month: '', year: '1990' });
  });

  it('can put the month first', async () => {
    await renderWithPorts(
      <DatePartsField labels={{ day: 'Day', month: 'Month', year: 'Year' }} order={['month', 'day', 'year']} value={EMPTY_DATE_PARTS} onChange={() => {}} />,
      { wrapper: Themed }
    );
    expect(screen.getAllByTestId(/^dob-/).map((field) => field.props.testID)).toEqual(['dob-month', 'dob-day', 'dob-year']);
  });

  it('parseDateParts accepts real calendar days only and never judges age', () => {
    expect(parseDateParts({ day: '6', month: '3', year: '1990' })).toEqual({ year: 1990, month: 3, day: 6 });
    expect(parseDateParts({ day: '29', month: '02', year: '2024' })).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parseDateParts({ day: '29', month: '2', year: '2023' })).toBeNull();
    expect(parseDateParts({ day: '29', month: '2', year: '1900' })).toBeNull();
    expect(parseDateParts({ day: '29', month: '2', year: '2000' })).toEqual({ year: 2000, month: 2, day: 29 });
    expect(parseDateParts({ day: '31', month: '4', year: '2001' })).toBeNull();
    expect(parseDateParts({ day: '0', month: '1', year: '2001' })).toBeNull();
    expect(parseDateParts({ day: '1', month: '13', year: '2001' })).toBeNull();
    expect(parseDateParts({ day: '1', month: '1', year: '201' })).toBeNull();
    expect(parseDateParts({ day: '', month: '1', year: '2001' })).toBeNull();
    expect(parseDateParts(EMPTY_DATE_PARTS)).toBeNull();
    // A date in the future, or of a child, is still a real date: the age gate command decides what it means.
    expect(parseDateParts({ day: '1', month: '1', year: '2099' })).toEqual({ year: 2099, month: 1, day: 1 });
  });

  it('time parts round-trip HH:mm and refuse impossible times', async () => {
    expect(parseTimeParts({ hour: '8', minute: '5' })).toBe('08:05');
    expect(parseTimeParts({ hour: '22', minute: '00' })).toBe('22:00');
    expect(parseTimeParts({ hour: '24', minute: '00' })).toBeNull();
    expect(parseTimeParts({ hour: '12', minute: '60' })).toBeNull();
    expect(parseTimeParts({ hour: '', minute: '30' })).toBeNull();
    expect(timePartsOf('07:45')).toEqual({ hour: '07', minute: '45' });
    expect(timePartsOf(null)).toEqual({ hour: '', minute: '' });
    const onChange = jest.fn();
    await renderWithPorts(
      <TimePartsField legend="Note time" labels={{ hour: 'Hour', minute: 'Minute' }} value={{ hour: '', minute: '' }} onChange={onChange} testIDs={{ hour: 'h', minute: 'm' }} />,
      { wrapper: Themed }
    );
    await fireEvent.changeText(screen.getByTestId('h'), '19');
    expect(onChange).toHaveBeenLastCalledWith({ hour: '19', minute: '' });
  });
});

describe('rows, select, banner, ring, bubble, layout', () => {
  it('a toggle row is one switch as large as the row', async () => {
    const onValueChange = jest.fn();
    await renderWithPorts(<ToggleRow testID={TEST_IDS.settings.toggle('calm visuals')} label="Calm visuals" detail="Static poses and no confetti" value={false} onValueChange={onValueChange} />, {
      wrapper: Themed,
    });
    const row = screen.getByTestId('toggle-calm-visuals');
    expect(row.props.accessibilityRole).toBe('switch');
    expect(row).not.toBeChecked();
    expect(row.props.accessibilityLabel).toBe('Calm visuals. Static poses and no confetti');
    expect(styleOf(row).minHeight).toBeGreaterThanOrEqual(MIN_TARGET);
    await fireEvent.press(row);
    expect(onValueChange).toHaveBeenCalledWith(true);
  });

  it('a list row is a button only when it leads somewhere', async () => {
    const onPress = jest.fn();
    await renderWithPorts(
      <>
        <ListRow testID="plain" title="Goal" value="Break" />
        <ListRow testID="link" title="Privacy and data" detail="Pause, export, erase" onPress={onPress} />
      </>,
      { wrapper: Themed }
    );
    expect(screen.getByTestId('plain').props.accessibilityRole).toBeUndefined();
    expect(screen.getByTestId('link').props.accessibilityRole).toBe('button');
    expect(screen.getByTestId('link').props.accessibilityLabel).toBe('Privacy and data. Pause, export, erase');
    expect(styleOf(screen.getByTestId('link')).minHeight).toBeGreaterThanOrEqual(MIN_TARGET);
    await fireEvent.press(screen.getByTestId('link'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('12.8 rule 5: a list row lets its value drop under the title instead of squeezing the title until its words break', async () => {
    await renderWithPorts(<ListRow testID="row" title="Show numbers for another country" value="United Kingdom" onPress={() => {}} />, { wrapper: Themed });
    const title = screen.getByText('Show numbers for another country');
    const value = screen.getByText('United Kingdom');
    const titleBox = title.parent;
    const valueBox = value.parent;
    expect(titleBox).not.toBeNull();
    expect(valueBox).not.toBeNull();
    if (titleBox === null || valueBox === null) return;
    // Both sit in one wrapping line box...
    expect(titleBox.parent).toBe(valueBox.parent);
    expect(titleBox.parent === null ? null : styleOf(titleBox.parent)).toMatchObject({ flex: 1, flexDirection: 'row', flexWrap: 'wrap' });
    // ...the title never narrower than most of the row, so it cannot be squeezed into a one-word column...
    expect(styleOf(titleBox)).toMatchObject({ flexGrow: 1, flexShrink: 1, minWidth: '60%' });
    // ...and the value has no fixed share of the row: it takes the next line when it does not fit.
    expect(styleOf(valueBox).maxWidth).toBe('100%');
    expect(styleOf(valueBox).width).toBeUndefined();
    // Nothing in the row limits its lines or fixes its height.
    expect(title.props.numberOfLines).toBeUndefined();
    expect(value.props.numberOfLines).toBeUndefined();
    expect(styleOf(screen.getByTestId('row')).height).toBeUndefined();
    expect(screen.getByTestId('row').props.accessibilityLabel).toBe('Show numbers for another country. United Kingdom');
  });

  it('a select opens in place (no picker, no modal), and closes on a choice', async () => {
    const onChange = jest.fn();
    await renderWithPorts(
      <SelectField
        testID={TEST_IDS.onboarding.countryPicker}
        label="Country"
        placeholder="Choose"
        value={null}
        onChange={onChange}
        options={[
          { value: 'GB', label: 'United Kingdom' },
          { value: 'US', label: 'United States' },
        ]}
        optionTestID={TEST_IDS.onboarding.country}
      />,
      { wrapper: Themed }
    );
    const field = screen.getByTestId(TEST_IDS.onboarding.countryPicker);
    expect(field.props.accessibilityLabel).toBe('Country: Choose');
    expect(field).toBeCollapsed();
    expect(screen.queryByTestId(TEST_IDS.onboarding.country('US'))).toBeNull();
    await fireEvent.press(field);
    expect(screen.getByTestId(TEST_IDS.onboarding.countryPicker)).toBeExpanded();
    await fireEvent.press(screen.getByTestId(TEST_IDS.onboarding.country('US')));
    expect(onChange).toHaveBeenCalledWith('US');
    expect(screen.queryByTestId(TEST_IDS.onboarding.country('US'))).toBeNull();
  });

  it('a banner has its contract test id, a mark and words, an optional action and a named close control', async () => {
    const onDismiss = jest.fn();
    const onAction = jest.fn();
    await renderWithPorts(<Banner kind="update" text="An update is ready." action={{ label: 'See how', onPress: onAction }} onDismiss={onDismiss} dismissLabel="Close" />, { wrapper: Themed });
    const banner = screen.getByTestId(TEST_IDS.home.updateBanner);
    expect(within(banner).getByText('An update is ready.')).toBeTruthy();
    await fireEvent.press(within(banner).getByText('See how'));
    await fireEvent.press(within(banner).getByLabelText('Close'));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('a banner that asks a question gives both answers in words: two labelled buttons of full target size, and no bare close mark', async () => {
    const onYes = jest.fn();
    const onNo = jest.fn();
    await renderWithPorts(
      <Banner
        kind="travel"
        text="A question?"
        action={{ label: 'Yes please', onPress: onYes, testID: 'answer-yes' }}
        secondAction={{ label: 'No, keep it', onPress: onNo, testID: 'answer-no' }}
      />,
      { wrapper: Themed }
    );
    const banner = screen.getByTestId(TEST_IDS.banner('travel'));
    const buttons = within(banner).getAllByRole('button');
    expect(buttons.map((button) => button.props.testID)).toEqual(['answer-yes', 'answer-no']);
    expect(buttons.map((button) => button.props.accessibilityLabel)).toEqual(['Yes please', 'No, keep it']);
    expect(screen.getByTestId('answer-yes')).toHaveTextContent('Yes please');
    expect(screen.getByTestId('answer-no')).toHaveTextContent('No, keep it');
    for (const button of buttons) {
      expect(styleOf(button).minHeight).toBeGreaterThanOrEqual(48);
      // Neither can be pushed wider than the banner at large text: the label wraps instead.
      expect(styleOf(button).maxWidth).toBe('100%');
    }
    // They sit in a row that wraps, so at 200% text one goes under the other.
    expect(buttons[0].parent === null ? null : styleOf(buttons[0].parent)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    await fireEvent.press(screen.getByTestId('answer-no'));
    await fireEvent.press(screen.getByTestId('answer-yes'));
    expect(onNo).toHaveBeenCalledTimes(1);
    expect(onYes).toHaveBeenCalledTimes(1);
  });

  it('a progress ring is exposed as a labelled progress bar with a value, and holds its range', async () => {
    await renderWithPorts(
      <>
        <ProgressRing testID="ring" progress={0.4} accessibilityLabel="Progress to the next stage">
          <Text>40%</Text>
        </ProgressRing>
        <ProgressRing testID="over" progress={7} accessibilityLabel="x" />
        <ProgressRing testID="nan" progress={Number.NaN} accessibilityLabel="x" color="gauge" />
      </>,
      { wrapper: Themed }
    );
    const ring = screen.getByTestId('ring');
    expect(ring.props.accessibilityRole).toBe('progressbar');
    expect(ring.props.accessibilityLabel).toBe('Progress to the next stage');
    // Given as aria props: React Native turns them into the platform's value, and a browser gets them as they are.
    expect(ring).toHaveAccessibilityValue({ min: 0, max: 100, now: 40 });
    expect(ring.props['aria-valuenow']).toBe(40);
    expect(within(ring).getByText('40%')).toBeTruthy();
    expect(screen.getByTestId('over')).toHaveAccessibilityValue({ now: 100 });
    expect(screen.getByTestId('nan')).toHaveAccessibilityValue({ now: 0 });
  });

  it('12.8 rule 5: the ring grows with the OS text size, so the words inside it are not clipped', async () => {
    const setFontScale = async (fontScale: number): Promise<void> => {
      await act(async () => {
        Dimensions.set({ window: { width: 360, height: 760, scale: 2, fontScale }, screen: { width: 360, height: 760, scale: 2, fontScale } });
      });
    };
    await setFontScale(2);
    try {
      await renderWithPorts(<ProgressRing testID="ring" progress={0.5} accessibilityLabel="x" size={72} />, { wrapper: Themed });
      expect(styleOf(screen.getByTestId('ring'))).toMatchObject({ width: 144, height: 144 });
      await setFontScale(3.1);
      expect(styleOf(screen.getByTestId('ring'))).toMatchObject({ width: 144, height: 144 });
      await setFontScale(1);
      expect(styleOf(screen.getByTestId('ring'))).toMatchObject({ width: 72, height: 72 });
    } finally {
      await setFontScale(1);
    }
  });

  it("the companion's bubble holds real text and a footer", async () => {
    await renderWithPorts(<Bubble testID={TEST_IDS.home.arrivalNote} footer={<Text testID="footer">f</Text>}>Morning. The kettle is on.</Bubble>, { wrapper: Themed });
    const bubble = screen.getByTestId(TEST_IDS.home.arrivalNote);
    expect(within(bubble).getByText('Morning. The kettle is on.')).toBeTruthy();
    expect(within(bubble).getByTestId('footer')).toBeTruthy();
  });

  it('layout pieces use the token spacing and a scrolling body', async () => {
    await renderWithPorts(
      <ScreenBody testID="body">
        <SectionHeader testID="section" title="Privacy and data" detail="Three taps from Home" />
        <VStack testID="v" gap="xl">
          <Text>a</Text>
        </VStack>
        <HStack testID="h" wrap>
          <Text>b</Text>
        </HStack>
        <Card testID="card">
          <Text>c</Text>
        </Card>
        <Divider />
      </ScreenBody>,
      { wrapper: Themed }
    );
    expect(styleOf(screen.getByTestId('v')).gap).toBe(24);
    expect(styleOf(screen.getByTestId('h'))).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 });
    expect(styleOf(screen.getByTestId('card'))).toMatchObject({ backgroundColor: '#FFFFFF', borderRadius: 20, padding: 16 });
    expect(screen.getByTestId('body').props.keyboardShouldPersistTaps).toBe('handled');
    expect(within(screen.getByTestId('section')).getByRole('header', { name: 'Privacy and data' })).toBeTruthy();
  });
});
