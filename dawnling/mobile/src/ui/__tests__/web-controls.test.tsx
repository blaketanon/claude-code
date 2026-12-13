// The kit's controls as the WEB build delivers them (WCAG 4.1.2: name, role, value). Rendered with
// react-native-web into a jsdom page by `./web/harness`.
//
// react-native-web forwards the `aria-*` props to the DOM and drops `accessibilityState` and
// `accessibilityValue`, so the state of every choice control is asserted here on the DOM itself: a native
// tree test passes either way. Space must also operate radios, tick boxes and the switch, as it does native ones.
// Must stay the first import: it puts a browser page in place before react-native-web is loaded.
import { cleanupWeb, click, doc, getId, pressKey, renderWeb } from './web/harness';

import { useState } from 'react';
import type { ReactElement } from 'react';
import { Text, View } from 'react-native';

import { TEST_IDS } from '@/contracts/testIds';

import { ReportControl } from '../ai/AiTag';
import { Button, IconButton } from '../primitives/Button';
import { CheckRow, Chip, ChoiceList, SegmentedControl } from '../primitives/choices';
import { ProgressRing } from '../primitives/feedback';
import { SelectField, ToggleRow } from '../primitives/fields';
import { RatingRow } from '../primitives/RatingRow';
import { NotSavedChip } from '../safety/NotSavedChip';
import { SafetyTemplateView } from '../safety/SafetyTemplateView';
import { NOTE_TARGET } from './testkit';

function Controls(): ReactElement {
  const [rating, setRating] = useState<number | null>(10);
  const [ticked, setTicked] = useState(true);
  const [answer, setAnswer] = useState<'yes' | 'no' | null>('no');
  const [chip, setChip] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [on, setOn] = useState(true);
  const [country, setCountry] = useState<'GB' | 'US' | null>(null);
  const [presses, setPresses] = useState(0);
  return (
    <View>
      <RatingRow value={rating} onSelect={setRating} accessibilityLabel="How strong is it?" />
      <CheckRow testID="check" label="A bit shaky" selected={ticked} onPress={() => setTicked(!ticked)} />
      <CheckRow testID="check-disabled" label="Unavailable" selected={false} disabled onPress={() => setTicked(!ticked)} />
      <ChoiceList
        testID="answers"
        accessibilityLabel="A question"
        value={answer}
        onChange={setAnswer}
        options={[
          { value: 'yes', label: 'Yes', testID: 'opt-yes' },
          { value: 'no', label: 'No', testID: 'opt-no' },
        ]}
      />
      <Chip testID="chip-check" role="checkbox" label="Stress" selected={chip} onPress={() => setChip(!chip)} />
      <Chip testID="chip-chosen" label="Chosen" selected onPress={() => {}} />
      <Chip testID="chip-action" label="Action" onPress={() => setPresses(presses + 1)} />
      <SegmentedControl
        accessibilityLabel="Theme"
        value={theme}
        onChange={setTheme}
        segments={[
          { value: 'light', label: 'Light', testID: 'seg-light' },
          { value: 'dark', label: 'Dark', testID: 'seg-dark' },
        ]}
      />
      <ToggleRow testID="switch" label="Calm visuals" value={on} onValueChange={setOn} />
      <SelectField
        testID="select"
        label="Country"
        placeholder="Choose"
        value={country}
        onChange={setCountry}
        options={[
          { value: 'GB', label: 'United Kingdom' },
          { value: 'US', label: 'United States' },
        ]}
        optionTestID={(value) => `country-${value}`}
      />
      <ProgressRing testID="ring" progress={0.4} accessibilityLabel="Progress to the next stage" />
      <Button testID="quiet" variant="quiet" label="I'm okay" onPress={() => setPresses(presses + 1)} />
      <Button testID="quiet-link" variant="quiet" role="link" label="More than a craving?" onPress={() => {}} />
      <Button testID="chosen" label="Check in with me later" selected onPress={() => {}} />
      <Button testID="disabled" label="Next" disabled onPress={() => setPresses(presses + 1000)} />
      <IconButton testID="icon-disabled" icon="minus" accessibilityLabel="One less" disabled onPress={() => {}} />
      <ReportControl target={NOTE_TARGET} />
      <Text testID="presses">{String(presses)}</Text>
    </View>
  );
}

const attr = (testId: string, name: string): string | null => getId(testId).getAttribute(name);

afterEach(cleanupWeb);

describe('choice controls expose their state in the DOM (WCAG 4.1.2)', () => {
  it('the 0-10 rating: eleven radios in a named group, exactly the chosen one checked', async () => {
    await renderWeb(<Controls />);
    const radios = [...doc.querySelectorAll('[role="radiogroup"][aria-label="How strong is it?"] [role="radio"]')];
    expect(radios).toHaveLength(11);
    expect(radios.filter((radio) => radio.getAttribute('aria-checked') === 'true').map((radio) => radio.getAttribute('aria-label'))).toEqual(['10']);
    expect(radios.filter((radio) => radio.getAttribute('aria-checked') === 'false')).toHaveLength(10);

    await click(getId(TEST_IDS.sos.rating(3)));
    expect(attr(TEST_IDS.sos.rating(3), 'aria-checked')).toBe('true');
    expect(attr(TEST_IDS.sos.rating(10), 'aria-checked')).toBe('false');
  });

  it('tick rows, radios, chips, segments and the switch say checked or not, and follow a click', async () => {
    await renderWeb(<Controls />);
    expect(attr('check', 'role')).toBe('checkbox');
    expect(attr('check', 'aria-checked')).toBe('true');
    expect(attr('opt-no', 'aria-checked')).toBe('true');
    expect(attr('opt-yes', 'aria-checked')).toBe('false');
    expect(attr('chip-check', 'aria-checked')).toBe('false');
    expect(attr('seg-dark', 'aria-checked')).toBe('true');
    expect(attr('seg-light', 'aria-checked')).toBe('false');
    expect(attr('switch', 'role')).toBe('switch');
    expect(attr('switch', 'aria-checked')).toBe('true');

    for (const id of ['check', 'opt-yes', 'chip-check', 'seg-light', 'switch']) await click(getId(id));
    expect(attr('check', 'aria-checked')).toBe('false');
    expect(attr('opt-yes', 'aria-checked')).toBe('true');
    expect(attr('opt-no', 'aria-checked')).toBe('false');
    expect(attr('chip-check', 'aria-checked')).toBe('true');
    expect(attr('seg-light', 'aria-checked')).toBe('true');
    expect(attr('switch', 'aria-checked')).toBe('false');
  });

  it('a disabled control says so', async () => {
    await renderWeb(<Controls />);
    for (const id of ['check-disabled', 'disabled', 'icon-disabled']) expect(attr(id, 'aria-disabled')).toBe('true');
    expect(attr('check', 'aria-disabled')).not.toBe('true');
  });

  it('the select trigger says whether its list is open', async () => {
    await renderWeb(<Controls />);
    expect(attr('select', 'aria-expanded')).toBe('false');
    await click(getId('select'));
    expect(attr('select', 'aria-expanded')).toBe('true');
    expect(attr('country-GB', 'aria-checked')).toBe('false');
    await click(getId('country-GB'));
    expect(attr('select', 'aria-expanded')).toBe('false');
    expect(attr('select', 'aria-label')).toBe('Country: United Kingdom');
  });

  it('the progress ring is a progress bar with a value', async () => {
    await renderWeb(<Controls />);
    expect(attr('ring', 'role')).toBe('progressbar');
    expect(attr('ring', 'aria-label')).toBe('Progress to the next stage');
    expect([attr('ring', 'aria-valuemin'), attr('ring', 'aria-valuemax'), attr('ring', 'aria-valuenow')]).toEqual(['0', '100', '40']);
  });

  it('a button that stands for a choice made is a pressed button (aria-selected is not allowed on a button)', async () => {
    await renderWeb(<Controls />);
    for (const id of ['chosen', 'chip-chosen']) {
      expect(attr(id, 'role')).toBe('button');
      expect(attr(id, 'aria-pressed')).toBe('true');
      expect(attr(id, 'aria-selected')).toBeNull();
    }
    expect(attr('chip-action', 'aria-pressed')).toBeNull();
  });
});

describe('roles (WCAG 4.1.2)', () => {
  it('a quiet button that acts here is a button; only one that navigates is a link', async () => {
    await renderWeb(<Controls />);
    expect(attr('quiet', 'role')).toBe('button');
    expect(attr('quiet-link', 'role')).toBe('link');
    // The report control opens a sheet: a button.
    expect(attr(TEST_IDS.ai.reportControl, 'role')).toBe('button');
  });

  it("[I'm okay — this isn't about me right now] and [Keep this message] are buttons", async () => {
    await renderWeb(
      <View>
        <SafetyTemplateView cardId="crisis.self_harm" onClose={() => {}} />
        <NotSavedChip onKeep={() => {}} />
      </View>
    );
    expect(attr(TEST_IDS.safety.action('im_okay'), 'role')).toBe('button');
    expect(attr(TEST_IDS.safety.keepMessage, 'role')).toBe('button');
  });
});

describe('keyboard on the web: Space operates what it operates natively', () => {
  it('toggles a tick row, a tick chip and the switch, and picks a radio, a segment and a rating', async () => {
    await renderWeb(<Controls />);
    // Space must not scroll the page: the keydown is cancelled.
    expect(await pressKey(getId('check'), ' ')).toBe(false);
    expect(attr('check', 'aria-checked')).toBe('false');
    await pressKey(getId('check'), ' ');
    expect(attr('check', 'aria-checked')).toBe('true');

    await pressKey(getId('chip-check'), ' ');
    expect(attr('chip-check', 'aria-checked')).toBe('true');
    await pressKey(getId('switch'), ' ');
    expect(attr('switch', 'aria-checked')).toBe('false');
    await pressKey(getId('opt-yes'), ' ');
    expect(attr('opt-yes', 'aria-checked')).toBe('true');
    await pressKey(getId('seg-light'), ' ');
    expect(attr('seg-light', 'aria-checked')).toBe('true');
    await pressKey(getId(TEST_IDS.sos.rating(4)), ' ');
    expect(attr(TEST_IDS.sos.rating(4), 'aria-checked')).toBe('true');
  });

  it('does nothing on a disabled row, and other keys are left alone', async () => {
    await renderWeb(<Controls />);
    await pressKey(getId('check-disabled'), ' ');
    expect(attr('check', 'aria-checked')).toBe('true');
    expect(await pressKey(getId('check'), 'a')).toBe(true);
    expect(attr('check', 'aria-checked')).toBe('true');
  });

  it('adds no second activation to a real button: the browser already turns Space on a <button> into one click', async () => {
    await renderWeb(<Controls />);
    for (const id of ['chip-action', 'quiet']) {
      expect(getId(id).tagName).toBe('BUTTON');
      await pressKey(getId(id), ' ');
    }
    // jsdom performs no default action, so any press counted here would be one the kit added on top of the browser's.
    expect(getId('presses').textContent).toBe('0');
    await click(getId('chip-action'));
    await click(getId('quiet'));
    expect(getId('presses').textContent).toBe('2');
    // A disabled button takes neither.
    await click(getId('disabled'));
    expect(getId('presses').textContent).toBe('2');
  });
});
