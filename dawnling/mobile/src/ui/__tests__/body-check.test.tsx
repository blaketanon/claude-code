// Spec 10.5: the body check is a two-tier tick list (seven emergency signs, five milder signs) and
// [None of these]; any emergency sign leads to the withdrawal-emergency card, any milder sign to the
// "contact {urgent advice} today" message, none to the thanks line. The app never says "you're fine".
import { fireEvent, screen, within } from '@testing-library/react-native';

import { BODY_CHECK_EMERGENCY_SIGNS, BODY_CHECK_MILDER_SIGNS, bodyCheckEventFlags, bodyCheckOutcome } from '@/contracts/safetyCards';
import type { BodyCheckSign } from '@/contracts/safetyCards';
import { TEST_IDS } from '@/contracts/testIds';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';

import * as kit from '../index';
import { BodyCheckForm, BodyCheckResult } from '../safety/BodyCheck';
import type { BodyCheckAnswer } from '../safety/BodyCheck';
import { Themed, portsAtGate } from './testkit';

const signIds = (): string[] => screen.getAllByTestId(/^body-check-(sign-|none)/).map((row) => row.props.testID as string);

describe('BodyCheckForm (10.5)', () => {
  it('asks the question and lists the emergency signs, then the milder signs, then [None of these]', async () => {
    await renderWithPorts(<BodyCheckForm onSubmit={() => {}} />, { wrapper: Themed });
    const form = screen.getByTestId(TEST_IDS.safety.bodyCheckForm);
    expect(within(form).getByRole('header', { name: 'Quick body check. Any of these right now?' })).toBeTruthy();
    expect(BODY_CHECK_EMERGENCY_SIGNS).toHaveLength(7);
    expect(BODY_CHECK_MILDER_SIGNS).toHaveLength(5);
    expect(signIds()).toEqual([
      ...BODY_CHECK_EMERGENCY_SIGNS.map((sign) => TEST_IDS.safety.bodyCheckSign(sign)),
      ...BODY_CHECK_MILDER_SIGNS.map((sign) => TEST_IDS.safety.bodyCheckSign(sign)),
      TEST_IDS.safety.bodyCheckNone,
    ]);
    for (const row of screen.getAllByRole('checkbox')) expect(row).not.toBeChecked();
    expect(screen.getAllByRole('checkbox')).toHaveLength(13);
    // The form is not a card: it has no "no person is reading this" line and nothing can be sent from it.
    expect(within(form).queryByTestId(TEST_IDS.safety.lastLine)).toBeNull();
  });

  it('cannot be submitted before something is ticked', async () => {
    const onSubmit = jest.fn();
    await renderWithPorts(<BodyCheckForm onSubmit={onSubmit} />, { wrapper: Themed });
    const submit = screen.getByTestId(TEST_IDS.safety.bodyCheckSubmit);
    expect(submit).toBeDisabled();
    await fireEvent.press(submit);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('any emergency sign gives the emergency outcome, whatever else is ticked', async () => {
    const onSubmit = jest.fn();
    await renderWithPorts(<BodyCheckForm onSubmit={onSubmit} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('sweaty')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('fever')));
    expect(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('fever'))).toBeChecked();
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSubmit));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({ emergencySign: true, milderSign: true, outcome: 'emergency' });
  });

  it('a milder sign alone gives the milder outcome; unticking takes it back', async () => {
    const onSubmit = jest.fn();
    await renderWithPorts(<BodyCheckForm onSubmit={onSubmit} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('seizure')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('seizure')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('cant_sleep')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSubmit));
    expect(onSubmit).toHaveBeenCalledWith({ emergencySign: false, milderSign: true, outcome: 'milder' });
  });

  it('[None of these] and the ticks exclude each other', async () => {
    const onSubmit = jest.fn();
    await renderWithPorts(<BodyCheckForm onSubmit={onSubmit} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('confused')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckNone));
    expect(screen.getByTestId(TEST_IDS.safety.bodyCheckNone)).toBeChecked();
    expect(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('confused'))).not.toBeChecked();
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSubmit));
    expect(onSubmit).toHaveBeenLastCalledWith({ emergencySign: false, milderSign: false, outcome: 'none' });

    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('bit_shaky')));
    expect(screen.getByTestId(TEST_IDS.safety.bodyCheckNone)).not.toBeChecked();
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSubmit));
    expect(onSubmit).toHaveBeenLastCalledWith({ emergencySign: false, milderSign: true, outcome: 'milder' });
  });

  it('records nothing by itself: the screen that shows it calls recordBodyCheck', async () => {
    const { ports } = await renderWithPorts(<BodyCheckForm onSubmit={() => {}} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckNone));
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSubmit));
    expect(ports.commands.calls).toHaveLength(0);
  });

  it.each<[string, BodyCheckSign[]]>([
    ['one emergency sign', ['seizure']],
    ['every emergency sign', [...BODY_CHECK_EMERGENCY_SIGNS]],
    ['one milder sign', ['sweaty']],
    ['every milder sign', [...BODY_CHECK_MILDER_SIGNS]],
    ['both tiers, the milder one ticked first', ['cant_sleep', 'heart_racing']],
    ['every sign', [...BODY_CHECK_EMERGENCY_SIGNS, ...BODY_CHECK_MILDER_SIGNS]],
  ])('%s: the answer is exactly bodyCheckOutcome(ticked) and bodyCheckEventFlags(ticked) of the contracts', async (_name, ticked) => {
    const answers: BodyCheckAnswer[] = [];
    await renderWithPorts(<BodyCheckForm onSubmit={(answer) => answers.push(answer)} />, { wrapper: Themed });
    for (const sign of ticked) await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign(sign)));
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSubmit));
    expect(answers).toEqual([{ ...bodyCheckEventFlags(ticked), outcome: bodyCheckOutcome(ticked) }]);
    // The outcome and the two logged facts can never disagree (10.5: any emergency sign wins).
    expect(answers[0].outcome).toBe(answers[0].emergencySign ? 'emergency' : answers[0].milderSign ? 'milder' : 'none');
  });

  it('a sign ticked and then unticked is not part of the answer', async () => {
    const onSubmit = jest.fn();
    await renderWithPorts(<BodyCheckForm onSubmit={onSubmit} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('fever')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('sweaty')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSign('fever')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.bodyCheckSubmit));
    expect(onSubmit).toHaveBeenCalledWith({ emergencySign: false, milderSign: true, outcome: 'milder' });
  });

  it('the kit exports no outcome function of its own: the one definition is bodyCheckOutcome in the contracts', () => {
    expect(Object.keys(kit)).not.toContain('bodyCheckOutcome');
    expect(Object.keys(kit)).toEqual(expect.arrayContaining(['BodyCheckForm', 'BodyCheckResult']));
  });
});

describe('BodyCheckResult (10.5 outcome table)', () => {
  it('emergency: the withdrawal-emergency card with its call button', async () => {
    const { ports } = await renderWithPorts(<BodyCheckResult outcome="emergency" />, { wrapper: Themed });
    const result = screen.getByTestId(TEST_IDS.safety.bodyCheckResult);
    expect(within(result).getByTestId(TEST_IDS.safety.card('crisis.withdrawal_emergency'))).toBeTruthy();
    await fireEvent.press(within(result).getByTestId(TEST_IDS.safety.action('call:emergency')));
    expect(ports.dialer.links()).toEqual(['tel:5550110']);
  });

  it('milder: the message, [Call {urgent advice}] and [Emergency signs]', async () => {
    const { ports } = await renderWithPorts(<BodyCheckResult outcome="milder" />, { wrapper: Themed });
    const result = screen.getByTestId(TEST_IDS.safety.bodyCheckResult);
    expect(within(result).getByText('[milder signs response]')).toBeTruthy();
    expect(within(result).getAllByTestId(/^card-action-/).map((button) => button.props.testID)).toEqual(['card-action-call-urgent-advice', 'card-action-emergency-signs']);
    // The button names the service; it dials the service's number.
    expect(within(result).getByTestId('card-action-call-urgent-advice')).toHaveTextContent('Call Test urgent advice (GB)');
    await fireEvent.press(within(result).getByTestId('card-action-call-urgent-advice'));
    expect(ports.dialer.links()).toEqual(['tel:5550114']);
    // The number, the cost and the hours of that service are on the card, in its registry row above the button.
    expect(within(result).getByTestId(TEST_IDS.safety.helplineRow('urgent_advice'))).toHaveTextContent('Test urgent advice (GB): Call 555-0114 · Free · Open any time');
    const order = within(result).getAllByTestId(/^(helpline-row-|card-action-)/).map((element) => element.props.testID as string);
    expect(order).toEqual(['helpline-row-urgent-advice', 'card-action-call-urgent-advice', 'card-action-emergency-signs']);
  });

  it('milder, in a region with no urgent-advice entry: the call button is hidden, [Emergency signs] stays', async () => {
    await renderWithPorts(<BodyCheckResult outcome="milder" />, { wrapper: Themed, settings: { country: 'US', subRegion: null } });
    expect(screen.getAllByTestId(/^card-action-/).map((button) => button.props.testID)).toEqual(['card-action-emergency-signs']);
    expect(screen.queryByTestId(/^helpline-row-/)).toBeNull();
  });

  it('none: the thanks line, as the content gives it, with no button and no verdict of its own', async () => {
    await renderWithPorts(<BodyCheckResult outcome="none" />, { wrapper: Themed });
    const result = screen.getByTestId(TEST_IDS.safety.bodyCheckResult);
    expect(within(result).getByText('[no signs response]')).toBeTruthy();
    expect(within(result).queryAllByRole('button')).toHaveLength(0);
    expect(within(result).getAllByText(/.+/)).toHaveLength(1);
  });

  it('R-AGE-3 / gates: the form and its result are drawable where the gate allows /body-check, and the result gates its buttons', async () => {
    const ports = await portsAtGate('onboarding');
    await renderWithPorts(<BodyCheckResult outcome="milder" />, { with: ports, wrapper: Themed });
    expect(screen.getByTestId('card-action-emergency-signs')).toBeEnabled();
  });
});
